// LibreDoc (AGPL-3.0).
import { X509Certificate } from 'node:crypto';
import { isIP } from 'node:net';
import { ConnectionOptions, rootCertificates, TLSSocket } from 'node:tls';
import { Client } from 'ldapts';

export const LDAP_TIMEOUT_MS = 8000;

export type LdapEndpoint = {
  url: string;
  startTls: boolean;
  caCert: string | null;
};

export type CertificateInfo = {
  subject: string;
  issuer: string;
  validTo: string;
  altNames: string;
  fingerprint256: string;
};

export const INVALID_CA =
  'The CA certificate cannot be read. Paste it as text (Base-64 encoded X.509).';
export const CA_HAS_PRIVATE_KEY =
  'This text contains a private key. Paste only the certificate.';

const PEM_BLOCK =
  /-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s]+-----END CERTIFICATE-----/g;

/** Checks a CA certificate or bundle and returns it as clean PEM text. */
export function normaliseCaBundle(input: string | null | undefined): string | null {
  const text = (input ?? '').trim();
  if (!text) return null;
  if (/PRIVATE KEY/.test(text)) throw new Error(CA_HAS_PRIVATE_KEY);
  let blocks = text.match(PEM_BLOCK) ?? [];
  if (blocks.length === 0 && /^[A-Za-z0-9+/=\s]+$/.test(text)) {
    blocks = [
      `-----BEGIN CERTIFICATE-----\n${text}\n-----END CERTIFICATE-----`,
    ];
  }
  if (blocks.length === 0) throw new Error(INVALID_CA);
  try {
    return blocks.map((b) => new X509Certificate(b).toString().trim()).join('\n');
  } catch {
    throw new Error(INVALID_CA);
  }
}

export const isLdaps = (url: string) => /^ldaps:\/\//i.test(url.trim());

function hostOf(url: string): string {
  return new URL(url).hostname.replace(/^\[|\]$/g, '');
}

export function tlsOptionsFor(endpoint: LdapEndpoint): ConnectionOptions {
  const host = hostOf(endpoint.url);
  const ownCa = endpoint.caCert?.match(PEM_BLOCK) ?? [];
  return {
    host,
    minVersion: 'TLSv1.2',
    rejectUnauthorized: true,
    ...(isIP(host) ? {} : { servername: host }),
    ...(ownCa.length ? { ca: [...rootCertificates, ...ownCa] } : {}),
  };
}

export function createLdapClient(
  endpoint: LdapEndpoint,
  timeoutMs = LDAP_TIMEOUT_MS,
): Client {
  return new Client({
    url: endpoint.url,
    timeout: timeoutMs,
    connectTimeout: timeoutMs,
    // ldapts starts TLS at once if tlsOptions is set, which breaks StartTLS
    ...(isLdaps(endpoint.url) ? { tlsOptions: tlsOptionsFor(endpoint) } : {}),
  });
}

const socketOf = (client: Client): TLSSocket | undefined =>
  (client as any).socket;

async function withDeadline<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Connection timeout')), timeoutMs);
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/** Switches an ldap:// connection to TLS. Does nothing for ldaps://. */
export async function secureConnection(
  client: Client,
  endpoint: LdapEndpoint,
  timeoutMs = LDAP_TIMEOUT_MS,
): Promise<void> {
  if (isLdaps(endpoint.url)) return;
  if (!endpoint.startTls) throw new Error('StartTLS is required');
  await withDeadline(client.startTLS(tlsOptionsFor(endpoint)), timeoutMs);
  if (socketOf(client)?.encrypted !== true) throw new Error('StartTLS failed');
}

export async function closeLdapClient(client: Client): Promise<void> {
  const socket = socketOf(client);
  await withDeadline(client.unbind(), 1000).catch(() => undefined);
  socket?.destroy();
}

export function peerCertificate(client: Client): CertificateInfo | undefined {
  return certificateInfo(socketOf(client)?.getPeerCertificate?.());
}

export function certificateInfo(cert: any): CertificateInfo | undefined {
  if (!cert?.fingerprint256) return undefined;
  const name = (n: any) => [n?.CN, n?.O].filter(Boolean).flat().join(', ');
  return {
    subject: name(cert.subject),
    issuer: name(cert.issuer),
    validTo: cert.valid_to ?? '',
    altNames: cert.subjectaltname ?? '',
    fingerprint256: cert.fingerprint256,
  };
}

const AD_BIND_ERRORS: Record<string, string> = {
  '525': 'The service account does not exist.',
  '52e': 'The service account or its password is wrong.',
  '530': 'The service account may not sign in at this time.',
  '531': 'The service account may not sign in from this computer.',
  '532': 'The password of the service account has expired.',
  '533': 'The service account is disabled.',
  '701': 'The service account has expired.',
  '773': 'The service account must change its password first.',
  '775': 'The service account is locked.',
};

const UNKNOWN_CA =
  /UNABLE_TO_|SELF_SIGNED_CERT|CERT_UNTRUSTED|unable to verify|unable to get (local )?issuer|self.signed certificate/i;

export function isInvalidCredentials(err: any): boolean {
  return err?.code === 49 || /invalid ?credentials/i.test(err?.message ?? '');
}

/** True if the server answered, so the connection itself works. */
export const isLdapResultError = (err: any): boolean =>
  typeof err?.code === 'number';

/** Turns a technical error into advice for the administrator. Never shown at sign-in. */
export function explainLdapError(err: any, endpoint: LdapEndpoint): string {
  const text = [err?.code, err?.message, err?.cause?.code, err?.cause?.message]
    .filter((v) => v !== undefined)
    .join(' ');
  if (isInvalidCredentials(err)) {
    const sub = /\bdata ([0-9a-f]{3})\b/i.exec(text)?.[1]?.toLowerCase();
    return (
      AD_BIND_ERRORS[sub] ??
      'The service account (bind DN or password) was rejected.'
    );
  }
  if (err?.code === 32) return 'The base DN was not found.';
  if (err?.code === 50) return 'The service account is not allowed to read here.';
  if (isLdapResultError(err)) {
    if (!isLdaps(endpoint.url) && [1, 2, 12, 52, 53].includes(err.code)) {
      return 'The server does not offer StartTLS. On a domain controller this usually means that no certificate is installed.';
    }
    if (err.code === 1) {
      return 'The server refuses the search. Enter a service account.';
    }
    return `The directory server reported error ${err.code}.`;
  }
  if (/ENOTFOUND|EAI_AGAIN/.test(text)) {
    return 'The server name was not found. Check the spelling and the DNS server of this machine.';
  }
  if (/ECONNREFUSED/.test(text)) {
    return 'The server refuses the connection. Check the port and the firewall.';
  }
  if (/ERR_TLS_CERT_ALTNAME_INVALID/.test(text)) {
    return 'The certificate was issued for a different name. Use the server name from the certificate, not an IP address.';
  }
  if (/CERT_HAS_EXPIRED|certificate has expired/i.test(text)) {
    return 'The certificate of the server has expired.';
  }
  if (UNKNOWN_CA.test(text)) {
    return 'The certificate comes from an unknown authority. Enter the CA certificate of your organisation.';
  }
  if (/UNSUPPORTED_PROTOCOL|PROTOCOL_VERSION|unsupported protocol|handshake failure/i.test(text)) {
    return 'The server only offers outdated encryption. TLS 1.2 or newer is required.';
  }
  if (/ECONNRESET|EPIPE|disconnected before secure|connection closed/i.test(text)) {
    return isLdaps(endpoint.url)
      ? 'The server closed the encrypted connection. On a domain controller this usually means that no certificate for LDAPS is installed.'
      : 'The server closed the connection. Check whether it supports StartTLS on this port.';
  }
  if (/EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|timeout|timed out/i.test(text)) {
    return 'The server does not answer. Check the address, port and firewall.';
  }
  if (/WRONG_VERSION_NUMBER|EPROTO|wrong version number|packet length too long/i.test(text)) {
    return 'This port does not speak TLS. Use port 636 for ldaps:// or ldap:// with StartTLS on port 389.';
  }
  if (/filter/i.test(text)) return 'The search filter is invalid.';
  return 'The connection to the directory server failed.';
}
