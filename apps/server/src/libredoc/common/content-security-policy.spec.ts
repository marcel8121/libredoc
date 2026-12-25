import { buildContentSecurityPolicy, inlineScriptHashes } from './content-security-policy';

describe('content security policy', () => {
  const html = '<script>a()</script><script type="module" src="/x.js"></script><script>b()</script>';

  it('allows exactly the inline scripts of the page', () => {
    expect(inlineScriptHashes(html)).toHaveLength(2);
    const policy = buildContentSecurityPolicy({ html, isHttps: true });
    const scripts = /script-src ([^;]+)/.exec(policy)[1];
    expect(scripts).not.toMatch(/unsafe-inline|'unsafe-eval'|https?:/);
    expect(policy).toContain("object-src 'none'");
  });

  it('adds the collaboration and draw.io servers if set', () => {
    const policy = buildContentSecurityPolicy({
      html, isHttps: true, collabUrl: 'https://collab.example/x', drawioUrl: 'http://drawio.local:8080/',
    });
    expect(policy).toContain('wss://collab.example');
    expect(/frame-src ([^;]+)/.exec(policy)[1]).toContain('http://drawio.local:8080');
    expect(policy).not.toContain('undefined');
  });
});
