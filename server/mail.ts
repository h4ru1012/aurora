// Sending e-mail (verification links) through an SMTP server such as Synology MailPlus.
// Settings come from the environment so the password never sits in the database:
//   SMTP_HOST, SMTP_PORT (587), SMTP_SECURE (true for 465), SMTP_USER, SMTP_PASS, MAIL_FROM,
//   SMTP_TLS_NAME (certificate name when connecting by IP, e.g. example.com), SMTP_INSECURE (skip the cert check).
// Tests set MAIL_CAPTURE_DIR: mails are written there as JSON instead of being sent.
import fs from 'node:fs';
import path from 'node:path';
import nodemailer, { type Transporter } from 'nodemailer';
import { config } from './config.ts';

const env = process.env;
const capture = env.MAIL_CAPTURE_DIR ? path.resolve(env.MAIL_CAPTURE_DIR) : '';

export const mailInfo = () => ({
  configured: !!capture || !!(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS),
  host: env.SMTP_HOST ?? null,
  port: Number(env.SMTP_PORT || (env.SMTP_SECURE === 'true' ? 465 : 587)),
  from: env.MAIL_FROM || env.SMTP_USER || null,
  /** Mails go to files instead of a server (tests, trying things locally). */
  capture: !!capture,
});

let transport: Transporter | null = null;
function getTransport(): Transporter {
  if (transport) return transport;
  if (capture) {
    fs.mkdirSync(capture, { recursive: true });
    transport = nodemailer.createTransport({ jsonTransport: true });
    return transport;
  }
  const info = mailInfo();
  if (!info.configured) throw new Error('메일 서버가 설정되지 않았어요. (SMTP_HOST, SMTP_USER, SMTP_PASS)');
  transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: info.port,
    secure: env.SMTP_SECURE === 'true',
    requireTLS: env.SMTP_SECURE !== 'true', // 587: always upgrade to TLS before sending the password
    auth: { user: env.SMTP_USER!, pass: env.SMTP_PASS! },
    tls: {
      ...(env.SMTP_TLS_NAME ? { servername: env.SMTP_TLS_NAME } : {}),
      ...(env.SMTP_INSECURE === 'true' ? { rejectUnauthorized: false } : {}),
    },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
  });
  return transport;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

// The site's "glass dark" look, as far as mail programs allow: no blur there, so the card is a solid
// dark panel with the brand glow painted as a gradient. Every colour is inline (mail strips <style>).
const P = 'font-size:14px;line-height:1.7;margin:0 0 12px;color:#c3c9d4';
const SMALL = 'font-size:12px;line-height:1.6;color:#9aa3b2';

function shell(title: string, inner: string, foot?: string): string {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"></head>
<body style="margin:0;padding:0;background:#07080d;font-family:-apple-system,'Segoe UI','Noto Sans KR','Malgun Gothic',sans-serif;color:#f4f5f7">
<div style="background:#07080d;background-image:linear-gradient(160deg,#1a1740 0%,#0b0c14 45%,#07080d 100%);padding:36px 16px">
<div style="max-width:520px;margin:0 auto;background:#141722;background-image:linear-gradient(140deg,rgba(90,79,207,0.30) 0%,rgba(91,127,230,0.08) 38%,rgba(20,23,34,0) 65%);border:1px solid #2a2e42;border-radius:18px;padding:32px">
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px"><tr>
<td style="padding-right:10px;vertical-align:middle"><img src="${esc(config.publicUrl)}/icon-192.png" width="36" height="36" alt="" style="display:block;border:0;border-radius:11px"></td>
<td style="vertical-align:middle;font-weight:700;font-size:17px;color:#f4f5f7">${esc(config.siteName)}</td>
</tr></table>
<h1 style="font-size:20px;line-height:1.4;margin:0 0 16px;color:#f4f5f7">${esc(title)}</h1>
${inner}
${foot ? `<div style="border-top:1px solid #2a2e42;margin-top:26px;padding-top:16px;${SMALL}">${esc(foot)}</div>` : ''}
</div></div></body></html>`;
}

function layout(title: string, lines: string[], button?: { label: string; url: string }, foot?: string): { html: string; text: string } {
  const html = shell(
    title,
    `${lines.map((l) => `<p style="${P}">${esc(l)}</p>`).join('\n')}
${button ? `<p style="margin:24px 0"><a href="${esc(button.url)}" style="display:inline-block;background:#5a4fcf;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:12px">${esc(button.label)}</a></p>
<p style="${SMALL};word-break:break-all">버튼이 안 되면 이 주소를 복사해 열어 주세요: ${esc(button.url)}</p>` : ''}`,
    foot,
  );
  const text = [config.siteName, '', title, '', ...lines, ...(button ? ['', `${button.label}: ${button.url}`] : []), ...(foot ? ['', foot] : [])].join('\n');
  return { html, text };
}

export async function sendMail(to: string, subject: string, body: { html: string; text: string }): Promise<void> {
  const info = mailInfo();
  const res = await getTransport().sendMail({
    from: { name: config.siteName, address: info.from ?? 'aurora@localhost' },
    to,
    subject: `[${config.siteName}] ${subject}`,
    html: body.html,
    text: body.text,
  });
  if (capture) {
    const file = path.join(capture, `${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
    fs.writeFileSync(file, JSON.stringify({ to, subject, text: body.text }));
    void res;
  }
}

/** Plain-language reason for a failed send (shown to the admin on "테스트 메일"). */
export function mailError(err: unknown): string {
  const e = err as { code?: string; responseCode?: number; message?: string };
  if (e.code === 'EAUTH' || e.responseCode === 535) return '메일 계정 아이디나 비밀번호가 맞지 않아요. (SMTP_USER, SMTP_PASS)';
  // (Before the next one: a certificate that is refused comes as a connection problem too.)
  if (/certificate|self.signed|altnames/i.test(e.message ?? ''))
    return `메일 서버 인증서를 확인하지 못했어요. 메일 서버를 IP 주소로 적었다면 SMTP_TLS_NAME 에 인증서 도메인(예: example.com)을 넣어 주세요. (${e.message})`;
  if (e.code === 'ECONNREFUSED' || e.code === 'ETIMEDOUT' || e.code === 'ESOCKET' || e.code === 'ECONNECTION')
    return `메일 서버에 연결하지 못했어요. 주소와 포트를 확인해 주세요. (${mailInfo().host}:${mailInfo().port})`;
  if (e.responseCode && e.responseCode >= 500) return `메일 서버가 거절했어요: ${e.message}`;
  return e.message || '메일을 보내지 못했어요.';
}

/** A big, easy-to-read 8-digit code. */
export function codeMail(code: string, purpose: 'signup' | 'change' | 'reset', minutes: number) {
  const pretty = `${code.slice(0, 4)} ${code.slice(4)}`;
  // No name in it: whatever someone types as their name at signup would otherwise go to any address they type.
  const intro =
    purpose === 'signup'
      ? `${config.siteName} 가입 화면에 아래 인증 코드를 넣어 주세요.`
      : purpose === 'reset'
        ? '비밀번호를 새로 정하려면 비밀번호 찾기 화면에 아래 코드를 넣어 주세요.'
        : '이메일을 바꾸려면 아래 인증 코드를 넣어 주세요.';
  const html = shell(
    purpose === 'reset' ? '비밀번호 찾기 코드' : '이메일 인증 코드',
    `<p style="${P};margin-bottom:20px">${esc(intro)}</p>
<div style="font-size:34px;font-weight:700;letter-spacing:6px;text-align:center;background:#1c1f30;border:1px solid #3a3f5c;color:#ffffff;border-radius:14px;padding:18px 0;font-family:ui-monospace,Menlo,Consolas,monospace">${pretty}</div>`,
    `이 코드는 ${minutes}분 동안 쓸 수 있어요. 요청한 적이 없다면 이 메일은 무시해 주세요. 코드는 다른 사람에게 알려 주지 마세요.`,
  );
  const text = `${config.siteName}\n\n${purpose === 'reset' ? '비밀번호 찾기 코드' : '이메일 인증 코드'}: ${pretty}\n\n${intro}\n이 코드는 ${minutes}분 동안 쓸 수 있어요. 요청한 적이 없다면 이 메일은 무시해 주세요.`;
  return { html, text };
}

/** 아이디 찾기: the ids registered with this address (only ever sent to the address itself). */
export const idMail = (names: string[]) =>
  layout(
    '아이디 찾기',
    [`이 이메일로 등록된 아이디예요: ${names.join(', ')}`, '로그인 화면에서 이 아이디로 로그인해 주세요. 비밀번호가 기억나지 않으면 "비밀번호 찾기"를 눌러 주세요.'],
    undefined,
    '요청한 적이 없다면 이 메일은 무시해 주세요. 누군가 이 주소를 잘못 넣었을 수 있어요.',
  );

/** The admin let them in. */
export const approvedMail = (username: string) =>
  layout('가입이 승인됐어요', [`이제 아이디 ${username} 로 로그인할 수 있어요.`], { label: '로그인하기', url: `${config.publicUrl}/login` }, '가입을 신청한 적이 없다면 이 메일은 무시해 주세요.');

export const newDeviceMail = (o: { username: string; device: string; ip: string; country: string | null; at: string }) =>
  layout(
    '처음 보는 기기에서 로그인했어요',
    [`아이디: ${o.username}`, `기기: ${o.device}`, `주소: ${o.ip}${o.country ? ` (${o.country})` : ''}`, `때: ${o.at}`, '내가 한 것이면 아무것도 하지 않아도 돼요. 아니라면 바로 비밀번호를 바꾸고, 내 정보에서 그 기기를 로그아웃시켜 주세요.'],
    { label: '내 정보 열기', url: `${config.publicUrl}/me` },
    '이 알림은 내 정보에서 끌 수 있어요.',
  );

export const testMail = (by: string) => layout('메일 설정 테스트', [`${by} 님이 관리 화면에서 보낸 테스트 메일이에요.`, '이 메일이 보이면 인증 메일도 잘 보내져요.']);
