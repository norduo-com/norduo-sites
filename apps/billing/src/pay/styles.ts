/*
 * The card page's CSS, inlined in every page so that nothing is fetched but the page itself:
 * colours from `apps/billing/DESIGN.md` §2, the spacing and radius tokens of
 * `docs/spacing-system.md` (this page has no Tailwind). The font stack falls back to the system
 * font until Bricolage Grotesque is self-hosted.
 */
export const payStyles = `
:root{--ink:#0F4A52;--muted:#4C7A80;--bg:#F3FAF7;--mint:#DCF1EC;--acc:#1F8075;--line:#DCE9E6;--warn:#8A4A0C;--warnbg:#FBE7CF;--red:#A1332A;--redbg:#F6DAD6;--info:#1F477F;--infobg:#EEF3FB;--tp:28px;--box:36px;--img:18px;--cp:16px}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;font-family:'Bricolage Grotesque',ui-sans-serif,system-ui,sans-serif;color:var(--ink);background:var(--bg);line-height:1.5;-webkit-font-smoothing:antialiased}
h1,p{margin:0}button,input{font:inherit;color:inherit}button{cursor:pointer}
.p{position:relative;display:flex;flex-direction:column;min-height:100vh;overflow:hidden}
.glow{position:absolute;inset:0;pointer-events:none;background:radial-gradient(40% 35% at 85% 0%,rgba(188,220,73,.28),transparent 70%),radial-gradient(35% 30% at 65% 5%,rgba(79,190,168,.22),transparent 70%)}
.p header,.p main,.p footer,.sandbox{position:relative}
.sandbox{background:repeating-linear-gradient(45deg,var(--warnbg),var(--warnbg) 12px,#F6D9B0 12px,#F6D9B0 24px);color:var(--warn);text-align:center;font-size:13px;font-weight:600;padding:6px 16px}
header{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:20px clamp(16px,3vw,40px)}
.logo{font-size:22px;font-weight:800;letter-spacing:-.5px;color:var(--ink);text-decoration:none}
.secure{display:inline-flex;align-items:center;gap:6px;min-height:30px;padding:0 12px;border-radius:999px;background:#fff;font-size:13px;font-weight:600;color:var(--acc);box-shadow:0 4px 14px rgba(15,74,82,.06)}
.url{font-size:12px;color:var(--muted);font-weight:500}
main{flex:1;display:flex;align-items:flex-start;justify-content:center;padding:12px 16px 48px}
.box{width:520px;max-width:100%;background:#fff;border-radius:var(--box);padding:var(--tp);display:flex;flex-direction:column;gap:20px;box-shadow:0 24px 60px rgba(15,74,82,.12)}
.box.wide{width:820px}
h1{font-size:34px;line-height:1.05;font-weight:800;letter-spacing:-1px}
.who{display:flex;align-items:center;gap:12px;padding:var(--cp);border-radius:var(--img);background:var(--bg)}
.av{flex:none;width:40px;height:40px;border-radius:12px;background:var(--ink);color:#fff;font-weight:800;display:flex;align-items:center;justify-content:center}
.who b{display:block}.who small{font-size:13px;color:var(--muted)}
.due{display:flex;flex-direction:column;gap:6px;padding:var(--cp);border-radius:var(--img);background:var(--ink);color:#fff}
.due .row1{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:4px 12px}
.due span{font-size:14px;color:#CFE6E2}.due b{font-size:26px;font-weight:800;letter-spacing:-.5px}
.due .ln{display:flex;justify-content:space-between;gap:12px;font-size:13px;color:#CFE6E2}
.due .isk{text-align:right;font-size:13px}
.due.zero{background:var(--mint);color:var(--ink)}.due.zero span{color:#36646A}.due.zero b{font-size:16px}
.note{display:flex;flex-direction:column;gap:4px;padding:12px var(--cp);border-radius:var(--img);font-size:14px}
[hidden]{display:none!important}
.note.info{background:var(--infobg);color:var(--info)}.note.warn{background:var(--warnbg);color:var(--warn)}
form{display:flex;flex-direction:column;gap:16px}
.rv{border:1.5px solid var(--line);border-radius:var(--img);padding:var(--cp);display:flex;flex-direction:column;gap:12px;min-height:212px}
.rv .brand{display:flex;justify-content:space-between;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.fld{display:flex;flex-direction:column;gap:6px;min-width:0;font-size:14px;font-weight:600}.row{display:flex;gap:12px}.row .fld{flex:1}
.inp{height:48px;border-radius:14px;border:1.5px solid var(--line);background:#fff;padding:0 14px;font-size:16px;font-weight:400;width:100%}
.inp.bad{border-color:var(--red)}.ferr{font-size:13px;color:var(--red);font-weight:600}
.fakehint{font-size:12px;color:var(--muted)}
.loading{flex:1;display:flex;align-items:center;justify-content:center;min-height:120px;color:var(--acc)}
.loading .spin{width:32px;height:32px;border-width:3px}
.rvfail{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;font-size:14px}
.chk{display:flex;gap:10px;align-items:flex-start;font-size:14px;cursor:pointer;min-height:44px}
.chk input{flex:none;width:20px;height:20px;margin:1px 0 0;accent-color:var(--acc)}
.chk.bad input{outline:2px solid var(--red);outline-offset:2px}
.tl{text-decoration:underline;text-underline-offset:3px}.chk .tl{color:var(--acc);font-weight:600}
.err{padding:10px 14px;border-radius:12px;background:var(--redbg);color:#8E2A22;font-size:14px;font-weight:600}
.btn{min-height:54px;padding:8px 18px;border:0;border-radius:999px;background:var(--acc);color:#fff;font-size:16px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:10px;width:100%;text-align:center;text-decoration:none;transition:transform .15s,background .15s}
.btn:hover:not([disabled]){background:#186b62;transform:translateY(-1px)}
.btn.sec{background:#fff;color:var(--ink);box-shadow:inset 0 0 0 1.5px var(--line)}.btn.sec:hover:not([disabled]){background:var(--bg)}
.btn.small{width:auto;min-height:44px}
.btn[disabled]{opacity:.55;cursor:not-allowed}
.back{align-self:center;display:flex;align-items:center;min-height:44px;font-size:14px;font-weight:600;color:var(--muted);text-decoration:underline;text-underline-offset:3px}
.spin{flex:none;width:18px;height:18px;border-radius:50%;border:2px solid currentColor;border-right-color:transparent;animation:sp .7s linear infinite}
.done{display:flex;flex-direction:column;align-items:center;text-align:center;gap:12px;padding:12px 0}
.ring{width:72px;height:72px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--acc);color:#fff;box-shadow:0 0 0 10px var(--mint);margin-bottom:8px;font-size:32px;font-weight:700}
.ring.red{background:var(--red);box-shadow:0 0 0 10px var(--redbg)}.ring.warn{background:var(--warn);box-shadow:0 0 0 10px var(--warnbg)}
.done h1{font-size:30px}.done p{color:var(--muted)}.done p strong{color:var(--ink)}.done .btn{margin-top:6px}
footer{display:flex;flex-wrap:wrap;justify-content:center;gap:6px 16px;padding:0 16px 28px;font-size:13px;color:var(--muted)}
footer a{color:inherit}
.ovl{position:fixed;inset:0;background:rgba(15,74,82,.45);display:flex;align-items:flex-start;justify-content:center;padding:160px 16px 16px;z-index:3}
.bank{width:380px;max-width:100%;background:#fff;color:#222;border-radius:8px;border:2px dashed #8b8f93;padding:22px;display:flex;flex-direction:column;gap:12px;font-family:ui-sans-serif,system-ui,sans-serif}
.bank button{height:44px;border-radius:6px;border:1px solid #555;background:#fff}
.sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.terms{display:flex;flex-direction:column;gap:16px}.terms h2{font-size:20px;margin:0}.terms section{background:var(--bg);border-radius:var(--img);padding:var(--cp);display:flex;flex-direction:column;gap:6px}
.terms .meta{color:var(--muted);font-size:14px}
@keyframes sp{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){*{animation-duration:2.5s!important;transition:none!important}}
@media (max-width:480px){.box{padding:24px 20px;border-radius:28px}h1{font-size:28px}.url{display:none}.row{gap:8px}}
@media print{.glow,.sandbox{display:none}.box{box-shadow:none;border:1px solid var(--line)}}
`
