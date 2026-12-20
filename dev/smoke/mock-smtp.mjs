// LibreDoc: minimaler SMTP-Empfaenger NUR fuer Tests. Bietet kein STARTTLS an, nimmt jede Mail an und merkt sie sich.
// SMTP auf :2525, Abruf per HTTP: GET :9200/mails (JSON), DELETE :9200/mails (leeren).
import net from 'node:net';
import http from 'node:http';

const mails = [];

net.createServer((sock) => {
  let buf = '', data = null, cur = { from: '', to: [], data: '' };
  const send = (s) => sock.write(s + '\r\n');
  send('220 mail-test ESMTP');
  sock.on('data', (chunk) => {
    buf += chunk.toString('latin1');
    for (;;) {
      if (data !== null) {
        const end = buf.indexOf('\r\n.\r\n');
        if (end < 0) return;
        cur.data = buf.slice(0, end); buf = buf.slice(end + 5); data = null;
        mails.push(cur); cur = { from: '', to: [], data: '' }; send('250 OK queued');
        continue;
      }
      const nl = buf.indexOf('\r\n');
      if (nl < 0) return;
      const line = buf.slice(0, nl); buf = buf.slice(nl + 2);
      const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === 'EHLO') { sock.write('250-mail-test\r\n250 SIZE 10485760\r\n'); }
      else if (cmd === 'HELO') send('250 mail-test');
      else if (cmd === 'MAIL') { cur.from = line.slice(10).replace(/[<>]/g, '').trim(); send('250 OK'); }
      else if (cmd === 'RCPT') { cur.to.push(line.slice(8).replace(/[<>]/g, '').trim()); send('250 OK'); }
      else if (cmd === 'DATA') { data = ''; send('354 go on'); }
      else if (cmd === 'STAR') send('502 STARTTLS not supported');
      else if (cmd === 'QUIT') { send('221 bye'); sock.end(); return; }
      else send('250 OK');
    }
  });
  sock.on('error', () => {});
}).listen(2525, '0.0.0.0');

http.createServer((req, res) => {
  if (req.method === 'DELETE') mails.length = 0;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(mails));
}).listen(9200, '0.0.0.0');
