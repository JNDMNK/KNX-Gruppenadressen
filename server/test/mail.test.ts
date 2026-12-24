import { createServer, type AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { createSmtpMailer } from '../src/services/mail.js';

/** Kleinster SMTP-Empfänger: nimmt eine Mail an und merkt sich Umschlag und Inhalt. */
async function smtpSink() {
  const lines: string[] = [];
  const server = createServer((socket) => {
    let data = false;
    let buffer = '';
    socket.write('220 sink\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const parts = buffer.split('\r\n');
      buffer = parts.pop() ?? '';
      for (const line of parts) {
        lines.push(line);
        if (data) {
          if (line === '.') {
            data = false;
            socket.write('250 ok\r\n');
          }
        } else if (line === 'DATA') {
          data = true;
          socket.write('354 go\r\n');
        } else if (line === 'QUIT') {
          socket.end('221 bye\r\n');
        } else {
          socket.write('250 ok\r\n');
        }
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { lines, port: (server.address() as AddressInfo).port, close: () => server.close() };
}

describe('SMTP-Versand', () => {
  it('schickt Absender mit Sonderzeichen und Empfänger korrekt', async () => {
    const sink = await smtpSink();
    const settings = {
      get: () => ({
        host: '127.0.0.1',
        port: sink.port,
        security: 'none',
        username: '',
        passwordEnc: null,
        fromName: 'Elektro Müller, GmbH <Büro>',
        fromEmail: 'planer@example.com',
      }),
    };
    const mailer = createSmtpMailer(
      settings as unknown as Parameters<typeof createSmtpMailer>[0],
      {} as Parameters<typeof createSmtpMailer>[1],
    );
    try {
      await mailer.send({
        to: 'kunde+test@example.org',
        subject: 'Einladung',
        text: 'Hallo',
        html: '<p>Hallo</p>',
      });
    } finally {
      sink.close();
    }
    expect(sink.lines).toContain('MAIL FROM:<planer@example.com>');
    expect(sink.lines).toContain('RCPT TO:<kunde+test@example.org>');
    expect(sink.lines).toContain('Subject: Einladung');
  });
});
