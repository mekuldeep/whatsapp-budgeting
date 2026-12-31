// A small mail server that behaves like Gmail, for tests. It keeps what it receives in mails: address -> code.
import net from 'node:net';
export function fakeGmail({ user, password, mails, seen = [] }) {
  const auth = Buffer.from(`\0${user}\0${password}`).toString('base64');
  return net.createServer(s => {
    let buf = '', data = false, to = ''; s.on('error', () => {}); s.write('220 smtp.example ESMTP\r\n');
    s.on('data', d => { buf += d; for (;;) {
      if (data) { const end = buf.indexOf('\r\n.\r\n'); if (end < 0) return; const mail = buf.slice(0, end); buf = buf.slice(end + 5); data = false; seen.push(mail); mails[to] = /^Subject: (\d{6})/m.exec(mail)[1]; s.write('250 2.0.0 OK\r\n'); continue; }
      const i = buf.indexOf('\r\n'); if (i < 0) return; const l = buf.slice(0, i); buf = buf.slice(i + 2);
      if (l.startsWith('EHLO')) { s.write('250-smtp.example at your service\r\n250-SIZE 3588'); setTimeout(() => s.write('2577\r\n250 AUTH LOGIN PLAIN\r\n'), 5); } // split on purpose
      else if (l.startsWith('AUTH')) s.write(l === 'AUTH PLAIN ' + auth ? '235 2.7.0 Accepted\r\n' : '535-5.7.8 Username and Password not accepted.\r\n535 5.7.8 for me@example.com\r\n');
      else if (l.startsWith('RCPT')) { to = /<(.*)>/.exec(l)[1]; s.write(to.startsWith('bounce') ? '550 5.1.1 no such user\r\n' : '250 2.1.5 OK\r\n'); }
      else if (l === 'DATA') { data = true; s.write('354 Go ahead\r\n'); } else if (l === 'QUIT') s.end('221 bye\r\n'); else s.write('250 OK\r\n');
    } });
  });
}
