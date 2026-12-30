import { MAX_CONTACT, MAX_MESSAGE, MIN_MESSAGE, type SupportResult } from './support'

const STYLE = `
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:#0b0f18;color:#cbd5e1;font:16px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:680px;margin:0 auto;padding:40px 22px 64px}
.brand{display:inline-flex;align-items:center;gap:10px;color:#fff;font-weight:700;text-decoration:none;font-size:18px}
.brand img{width:36px;height:36px}
h1{color:#fff;font-size:34px;line-height:1.2;margin:32px 0 10px}
h2{color:#fff;font-size:20px;margin:34px 0 8px}
.lead{font-size:18px;color:#e2e8f0;margin:0 0 6px}
.meta{color:#94a3b8;font-size:14px}
a{color:#ffb36b}
ul{padding-left:22px}
li{margin:6px 0}
form{display:grid;gap:16px;background:#131a28;border:1px solid #263044;border-radius:14px;padding:20px;margin-top:16px}
label{display:grid;gap:6px;font-weight:600;color:#fff;font-size:15px}
label span{font-weight:400;color:#94a3b8}
textarea,input{width:100%;padding:11px 12px;border:1px solid #334155;border-radius:9px;background:#0b0f18;color:#fff;font:inherit;font-weight:400;font-size:16px}
textarea{min-height:140px;resize:vertical}
textarea:focus,input:focus{outline:2px solid #ff8a4c;outline-offset:1px}
button{justify-self:start;border:0;border-radius:9px;background:#ff7a45;color:#160a04;font:inherit;font-weight:700;padding:11px 22px;cursor:pointer}
.trap{position:absolute;left:-9999px}
.note{padding:12px 16px;border-radius:10px;background:#12301f;color:#bbf7d0}
.note.bad{background:#3a1717;color:#fecaca}
footer{margin-top:48px;padding-top:20px;border-top:1px solid #1f2937;color:#94a3b8;font-size:14px;display:flex;flex-wrap:wrap;gap:8px 20px}
`

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function page(title: string, about: string, body: string) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Craterfall</title>
<meta name="description" content="${about}">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<style>${STYLE}</style>
</head>
<body>
<main>
<a class="brand" href="/"><img src="/icon.svg" alt="">Craterfall</a>
${body}
<footer><a href="/">Play Craterfall</a><a href="/privacy">Privacy Policy</a><a href="/support">Support</a><span>© 2026 Thomas Carriero</span></footer>
</main>
</body>
</html>`
}

export function privacyPage(analytics: boolean) {
  return page(
    'Privacy Policy',
    'How Craterfall handles your information in the iOS app and on the website.',
    `<h1>Privacy Policy</h1>
<p class="lead">The Craterfall iOS app collects no data.</p>
<p class="meta">Effective December 30, 2026. This policy covers the Craterfall app for iPhone and iPad and the website craterfall.tido.site, both run by Thomas Carriero.</p>

<h2>The iOS app</h2>
<p>Craterfall for iPhone and iPad runs entirely on your device.</p>
<ul>
<li>There are no accounts and no sign-in.</li>
<li>The app has no analytics, no advertising and no tracking, and it sends nothing to us or to anyone else.</li>
<li>Your settings and any player names you type are stored only on your device. Deleting the app removes them.</li>
</ul>
<p>The Privacy Policy and Support links in Settings open this website in your browser. The sections below apply to those visits.</p>

<h2>The website</h2>
<p>On craterfall.tido.site, your settings and player names are kept in your browser’s local storage. You can remove them by clearing your browser’s site data.</p>
<p>In an online match, the name you enter and your moves pass through our server to the other player. The server holds a match in memory only and discards it within about six hours after both players leave.</p>
<p>Like most websites, our server keeps short-lived access logs, including IP addresses, to keep the site running and to stop abuse. The game page loads its fonts from Google Fonts, which receives your IP address when it serves them.</p>
${analytics ? '<p>The game page also counts visits and started matches with privacy-focused analytics that use no advertising cookies and do not track you across sites.</p>' : ''}

<h2>Messages you send us</h2>
<p>If you use the contact form on our <a href="/support">Support</a> page, we keep your message and the email address you choose to include, and use them only to answer you and improve the game. Messages go to the same inbox as feedback for Set Daily, another game by the same developer, and Resend delivers them to us by email. We keep them for as long as we need them for that purpose. To have a message deleted, ask through the same form.</p>

<h2>Sharing</h2>
<p>We do not sell your personal information or share it for advertising.</p>

<h2>Children</h2>
<p>The app collects no personal information from anyone, including children. We do not knowingly collect personal information from children through the website. If you believe a child has sent us some, contact us and we will delete it.</p>

<h2>Changes and contact</h2>
<p>If this policy changes, we will post the new version here with a new effective date. For any question about privacy, use the contact form on our <a href="/support">Support</a> page.</p>`,
  )
}

const NOTES: Record<SupportResult, string> = {
  sent: 'Thanks, your message was sent. If you left an email address, we’ll reply there.',
  invalid: `Please write a message of ${MIN_MESSAGE} to ${MAX_MESSAGE} characters.`,
  limited: 'Too many messages were sent just now. Please try again in a few minutes.',
  failed: 'Your message could not be sent. Please try again in a moment.',
}

export function supportPage(result?: SupportResult, kept = { message: '', contact: '' }) {
  const note = result ? `<p class="note${result === 'sent' ? '' : ' bad'}" role="status">${NOTES[result]}</p>` : ''
  return page(
    'Support',
    'Help and contact for Craterfall on iPhone, iPad and the web.',
    `<h1>Support</h1>
<p class="lead">Found a bug or have a question about Craterfall? We’d like to hear from you.</p>

<h2 id="contact">Contact the developer</h2>
<p>Send a message with this form. Leave your email address if you’d like a reply.</p>
${note}
<form method="post" action="/support#contact">
<label>Message<textarea name="message" required minlength="${MIN_MESSAGE}" maxlength="${MAX_MESSAGE}">${escape(kept.message)}</textarea></label>
<label><div>Email <span>(optional, for a reply)</span></div><input type="email" name="contact" autocomplete="email" maxlength="${MAX_CONTACT}" value="${escape(kept.contact)}"></label>
<div class="trap" aria-hidden="true"><label>Website<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
<button type="submit">Send message</button>
</form>

<h2>How to play</h2>
<p>Each match lasts ten volleys. Hits on your opponent score points, hitting yourself costs points, and the higher score wins. Drag on the battlefield to aim, fine-tune with the angle dial and power gauge, then fire. Each tank can move four times per match.</p>

<h2>Does the app need an internet connection?</h2>
<p>No. The iPhone and iPad app works fully offline, with no account.</p>

<h2>I can’t hear anything</h2>
<p>On iPhone and iPad, Craterfall follows the silent switch and Silent Mode. Turn that off, then check that Sound is on in the game’s Settings.</p>

<h2>Haptics and camera shake</h2>
<p>Open Settings from the title screen or the in-match menu to set haptics to Off, Light or Full, or to turn off camera shake and motion.</p>

<h2>Resetting my settings</h2>
<p>Your settings stay on your device. Delete and reinstall the app to start fresh. See the <a href="/privacy">Privacy Policy</a> for details.</p>`,
  )
}
