#!/usr/bin/env bash
# LibreDoc: creates a short-lived test certificate for the LDAP test server (profile "test").
# The certificates shipped in the image have expired. Output: dev/ldap-certs/ (do not commit).
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p ldap-certs && cd ldap-certs
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -keyout ca.key -out ca.crt -subj "/CN=LibreDoc Test CA" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -keyout ldap.key -out ldap.csr -subj "/CN=ldap-test" 2>/dev/null
printf "subjectAltName=DNS:ldap-test" > san.cnf
openssl x509 -req -in ldap.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 30 -out ldap.crt -extfile san.cnf 2>/dev/null
openssl dhparam -out dhparam.pem 2048 2>/dev/null
chmod 644 *.crt *.key *.pem
echo "ok: $(pwd)"
