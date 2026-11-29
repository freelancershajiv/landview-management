"use client";

import Link from "next/link";
import { useState } from "react";
import ThemeSwitch from "@/components/theme-switch";

const nav = [
  { href: "/#home", label: "Home" },
  { href: "/#about", label: "About Us" },
  { href: "/accreditations", label: "Credentials" },
  { href: "/services", label: "Services" },
  { href: "/projects", label: "Projects" },
  { href: "/projects/map", label: "Map" },
  { href: "/team", label: "Team" },
  { href: "/feni", label: "Feni Office" },
  { href: "/contact", label: "Contact" },
];

const headerCss = `
  .public-header {
    position: sticky;
    top: 0;
    z-index: 100;
    background: var(--theme-bg-_060b10, #060b10);
    border-bottom: 1px solid var(--theme-line-rgba_255_255_255__10_, rgba(255,255,255,.10));
    backdrop-filter: blur(16px);
    box-shadow: none;
  }
  .public-nav-wrap { background: transparent !important; }
  .public-nav-inner {
    width: min(100% - 44px, 1240px) !important;
    min-height: 84px !important;
    display: flex;
    align-items: center !important;
    gap: 18px;
  }
  .public-brand {
    min-width: 300px !important;
    display: inline-flex;
    align-items: center;
    gap: 13px;
    color: var(--lv-text-on-chrome);
  }
  .public-brand img {
    width: 60px !important;
    height: 60px !important;
    object-fit: contain;
    filter: drop-shadow(0 4px 12px rgba(0,0,0,.35));
  }
  .public-brand-copy strong, .public-brand-copy span { display: block; }
  .public-brand-copy strong {
    font-family: Georgia, "Times New Roman", serif;
    font-size: 21px !important;
    line-height: 1;
    letter-spacing: .12em !important;
    color: var(--lv-text-on-chrome);
    white-space: nowrap;
  }
  .public-brand-copy strong em { color:var(--lv-brand-text); font-style: normal; }
  .public-brand-copy span {
    margin-top: 6px !important;
    color: var(--theme-ink-_f1f1f1, #f1f1f1) !important;
    font-size: 12px !important;
    font-weight: 700;
    letter-spacing: .18em !important;
  }
  .public-nav { display: flex; align-items: stretch; margin-left: auto; }
  .public-nav a {
    min-height: 84px !important;
    display: inline-flex;
    align-items: center;
    padding: 0 12px !important;
    border: 0 !important;
    color: var(--theme-ink-_e6e8ea, #e6e8ea) !important;
    font-size: 12px !important;
    font-weight: 800;
    letter-spacing: .02em !important;
    text-transform: uppercase;
  }
  .public-nav a::after {
    left: 12px !important;
    right: 12px !important;
    bottom: 18px !important;
    height: 2px !important;
    background:var(--lv-brand-primary) !important;
  }
  .public-nav a:hover { background: transparent !important; color:var(--lv-brand-text) !important; }
  .public-header-actions { display: flex; align-items: center; gap: 9px; margin-left: 8px; }
  .public-header-login {
    min-height: 40px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 0 14px;
    border: 1px solid var(--theme-line-rgba_214_31_38__55_, var(--lv-brand-border));
    border-radius: 7px;
    background: var(--lv-brand-soft);
    color: var(--lv-text-on-chrome) !important;
    font-size: 12px;
    font-weight: 900;
    letter-spacing: .05em;
    text-transform: uppercase;
    white-space: nowrap;
    transition: .18s ease;
  }
  .public-header-login b { color:var(--lv-brand-text); font-size: 12px; }
  .public-header-login:hover {
    border-color:var(--lv-brand-primary);
    color:var(--lv-brand-text) !important;
    background: var(--lv-brand-soft);
    transform: translateY(-1px);
  }
  .public-header-cta {
    min-height: 40px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0 18px;
    border: 1px solid var(--lv-brand-primary);
    border-radius: 7px;
    background:var(--lv-brand-primary);
    color:var(--lv-text-on-chrome);
    font-size: 12px;
    font-weight: 900;
    letter-spacing: .04em;
    text-transform: uppercase;
    box-shadow: inset 0 1px var(--theme-shadow-rgba_255_255_255__25_, rgba(255,255,255,.25));
    transition: .18s ease;
  }
  .public-header-cta:hover { transform: translateY(-1px); background:var(--lv-brand-primary-hover); border-color:var(--lv-brand-primary-hover); filter:none; }
  .public-menu-button { display: none; width: 42px; height: 42px; padding: 10px; border: 1px solid var(--theme-line-_36414c, #36414c); background: var(--theme-bg-_101820, #101820); }
  .public-menu-button span { display: block; height: 2px; margin: 4px 0; background: var(--lv-text-on-chrome); }

  /* Homepage reference match */
  .public-site .public-container { width: min(100% - 44px, 1240px) !important; }
  .public-site .lv-hero {
    padding: 0 0 32px !important;
    background: linear-gradient(90deg,var(--theme-bg-_06101a, #06101a) 0%,var(--theme-bg-_07131e, #07131e) 47%,var(--theme-bg-_081019, #081019) 100%) !important;
  }
  .public-site .lv-hero-grid {
    min-height: 570px !important;
    grid-template-columns: .92fr 1.08fr !important;
    gap: 0 !important;
    align-items: stretch !important;
  }
  .public-site .lv-hero-copy {
    max-width: none !important;
    padding: 64px 68px 54px 0 !important;
    display: flex !important;
    flex-direction: column;
    justify-content: center;
  }
  .public-site .lv-eyebrow {
    margin-bottom: 24px !important;
    color: var(--theme-ink-_96b9d2, #96b9d2) !important;
    font-size: 12px !important;
    font-weight: 800 !important;
    letter-spacing: .28em !important;
  }
  .public-site .lv-hero h1 {
    margin: 0 !important;
    font-family: Georgia, "Times New Roman", serif !important;
    font-size: clamp(58px, 4.5vw, 78px) !important;
    line-height: .94 !important;
    letter-spacing: -.035em !important;
    font-weight: 400 !important;
    color: var(--lv-text-on-chrome) !important;
  }
  .public-site .lv-hero h1 em {
    color:var(--lv-brand-text) !important;
    font-style: normal !important;
  }
  .public-site .lv-gold-rule {
    width: 84px !important;
    height: 3px !important;
    margin: 26px 0 20px !important;
    background:var(--lv-brand-primary) !important;
  }
  .public-site .lv-hero-copy p {
    max-width: 550px !important;
    margin: 0 !important;
    color: var(--theme-ink-_f1f4f6, #f1f4f6) !important;
    font-size: 12px !important;
    line-height: 1.8 !important;
  }
  .public-site .lv-hero-actions {
    margin-top: 30px !important;
    gap: 10px !important;
  }
  .public-site .lv-btn {
    min-height: 46px !important;
    padding: 0 22px !important;
    border-radius: 6px !important;
    font-size: 12px !important;
    font-weight: 900 !important;
    letter-spacing: .03em !important;
  }
  .public-site .lv-btn-gold {
    background:var(--lv-brand-primary) !important;
    color:var(--lv-text-on-chrome) !important;
    border-color:var(--lv-brand-text) !important;
  }
  .public-site .lv-btn-outline {
    color: var(--lv-text-on-chrome) !important;
    background: transparent !important;
    border-color:var(--lv-brand-text) !important;
  }
  .public-site .lv-hero-visual {
    min-height: 570px !important;
    border-left: 1px solid var(--theme-line-rgba_255_255_255__05_, rgba(255,255,255,.05)) !important;
    background-position: center 44% !important;
    background-size: cover !important;
    box-shadow: inset 80px 0 90px var(--theme-shadow-rgba_4_10_16__34_, rgba(4,10,16,.34)) !important;
  }
  .public-site .lv-hero-visual::before {
    background: linear-gradient(90deg, var(--theme-bg-rgba_6_15_24__42_, rgba(6,15,24,.42)) 0%, var(--theme-bg-rgba_6_15_24__06_, rgba(6,15,24,.06)) 30%, var(--theme-bg-rgba_6_15_24__03_, rgba(6,15,24,.03)) 100%), linear-gradient(0deg, var(--theme-bg-rgba_5_10_14__23_, rgba(5,10,14,.23)), transparent 42%) !important;
  }
  .public-site .lv-project-badge {
    right: 20px !important;
    bottom: 22px !important;
    width: 250px !important;
    max-width: calc(100% - 40px) !important;
    padding: 14px 16px !important;
    border-left: 3px solid var(--lv-brand-primary) !important;
    border-radius: 0 !important;
    background: var(--theme-bg-rgba_5_10_15__90_, rgba(5,10,15,.90)) !important;
    backdrop-filter: blur(10px) !important;
  }
  .public-site .lv-project-badge small {
    color:var(--lv-brand-text) !important;
    font-size: 12px !important;
    font-weight: 900 !important;
    letter-spacing: .12em !important;
  }
  .public-site .lv-project-badge strong {
    margin-top: 4px !important;
    font-family: Georgia, "Times New Roman", serif !important;
    font-size: 17px !important;
    font-weight: 400 !important;
    line-height: 1.15 !important;
  }
  .public-site .lv-project-badge span {
    margin-top: 5px !important;
    color: var(--theme-ink-_8d99a4, #8d99a4) !important;
    font-size: 12px !important;
  }
  .public-site .lv-hero-services {
    position: relative !important;
    z-index: 5 !important;
    margin-top: 0 !important;
    grid-template-columns: repeat(4,1fr) !important;
    border: 1px solid var(--theme-line-rgba_255_255_255__18_, rgba(255,255,255,.18)) !important;
    border-radius: 12px !important;
    background: var(--theme-bg-_09131d, #09131d) !important;
    overflow: hidden !important;
    box-shadow: none !important;
  }
  .public-site .lv-hero-services article {
    min-height: 96px !important;
    padding: 20px 28px !important;
    border-right: 1px solid var(--theme-line-rgba_255_255_255__16_, rgba(255,255,255,.16)) !important;
  }
  .public-site .lv-hero-services article:last-child { border-right: 0 !important; }
  .public-site .lv-hero-services b {
    color:var(--lv-brand-text) !important;
    font-size: 24px !important;
  }
  .public-site .lv-hero-services strong {
    color: var(--lv-text-on-chrome) !important;
    font-size: 12px !important;
    font-weight: 900 !important;
    letter-spacing: .02em !important;
  }
  .public-site .lv-hero-services span {
    color: var(--theme-ink-_c6d0d7, #c6d0d7) !important;
    font-size: 12px !important;
    line-height: 1.55 !important;
  }

  @media (max-width: 1180px) {
    .public-brand { min-width: 250px !important; }
    .public-brand-copy strong { font-size: 18px !important; }
    .public-header-login { padding: 0 12px; }
    .public-nav a { padding: 0 9px !important; }
    .public-site .lv-hero-copy { padding-right: 42px !important; }
  }
  @media (max-width: 900px) {
    .public-nav-inner { min-height: 74px !important; }
    .public-brand { min-width: 0 !important; }
    .public-brand img { width: 52px !important; height: 52px !important; }
    .public-brand-copy strong { font-size: 16px !important; }
    .public-brand-copy span { font-size: 12px !important; }
    .public-header-actions { margin-left: auto; }
    .public-header-login { min-height: 40px; padding: 0 11px; font-size: 12px; }
    .public-header-cta { display: none; }
    .public-menu-button { display: block; }
    .public-nav { position: absolute; left: 0; right: 0; top: 74px; display: none; grid-template-columns: repeat(2, minmax(0,1fr)); background: var(--theme-bg-_09111a, #09111a); border-top: 1px solid var(--theme-line-rgba_255_255_255__08_, rgba(255,255,255,.08)); box-shadow: 0 18px 30px var(--theme-shadow-rgba_0_0_0__28_, rgba(0,0,0,.28)); }
    .public-nav.open { display: grid; }
    .public-nav a { min-height: 52px !important; justify-content: flex-start; padding: 0 22px !important; border-bottom: 1px solid var(--theme-line-rgba_255_255_255__07_, rgba(255,255,255,.07)) !important; }
    .public-nav a::after { display: none; }
    .public-site .lv-hero-grid { grid-template-columns: 1fr !important; }
    .public-site .lv-hero-copy { padding: 52px 0 42px !important; }
    .public-site .lv-hero-visual { min-height: 520px !important; }
    .public-site .lv-hero-services { grid-template-columns: repeat(2,1fr) !important; }
    .public-site .lv-hero-services article:nth-child(2) { border-right: 0 !important; }
    .public-site .lv-hero-services article:nth-child(-n+2) { border-bottom: 1px solid var(--theme-line-rgba_255_255_255__16_, rgba(255,255,255,.16)) !important; }
  }
  @media (max-width: 560px) {
    .public-brand-copy span { display: none; }
    .public-brand-copy strong { font-size: 14px !important; }
    .public-header-login span { display: none; }
    .public-header-login { width: 40px; padding: 0; }
    .public-nav { grid-template-columns: 1fr; }
    .public-site .lv-hero h1 { font-size: 14vw !important; }
    .public-site .lv-hero-visual { min-height: 430px !important; }
    .public-site .lv-hero-services { grid-template-columns: 1fr !important; }
    .public-site .lv-hero-services article { border-right: 0 !important; border-bottom: 1px solid var(--theme-line-rgba_255_255_255__16_, rgba(255,255,255,.16)) !important; }
    .public-site .lv-hero-services article:last-child { border-bottom: 0 !important; }
  }

  .public-header { --pub-bg:#faf8f4; --pub-ink:#0b203d; --pub-line:#d7d9dc; --pub-red:#b90016; }
  html[data-theme="dark"] .public-header { --pub-bg:#101b2c; --pub-ink:#f5f7fa; --pub-line:#374558; --pub-red:#ff8188; }
  html body .public-header { background:var(--pub-bg) !important; color:var(--pub-ink) !important; border-bottom:1px solid var(--pub-line) !important; }
  html body .public-header .public-nav-inner { width:min(100% - 48px,1560px) !important; min-height:72px !important; gap:12px; justify-content:space-between; }
  html body .public-header .public-brand { min-width:0 !important; flex-shrink:0; gap:9px; color:var(--pub-ink) !important; }
  html body .public-header .public-brand img { width:48px !important; height:48px !important; filter:none; }
  html body .public-header .public-brand-copy strong { font:900 clamp(17px,1.55vw,25px)/1 Arial,Helvetica,sans-serif !important; letter-spacing:.035em !important; color:var(--pub-ink) !important; }
  html body .public-header .public-brand-copy strong em { color:inherit !important; }
  html body .public-header .public-brand-copy span { font-size:9px !important; letter-spacing:.13em !important; color:var(--pub-ink) !important; }
  html body .public-header .public-nav { margin-left:auto; gap:0; }
  html body .public-header .public-nav a { min-height:72px !important; padding:0 clamp(5px,.6vw,11px) !important; font-size:12px !important; text-transform:none; letter-spacing:0 !important; color:var(--pub-ink) !important; white-space:nowrap; }
  html body .public-header .public-nav a:hover,html body .public-header .public-nav a:focus-visible { color:var(--pub-red) !important; }
  html body .public-header .public-header-actions { gap:8px; margin-left:0; flex-shrink:0; }
  html body .public-header :is(.public-header-login,.public-header-client,.public-header-cta) { display:inline-flex; align-items:center; justify-content:center; min-height:40px; padding:0 10px; font-size:12px; font-weight:800; text-transform:none; letter-spacing:0; border-radius:4px; white-space:nowrap; }
  html body .public-header :is(.public-header-login,.public-header-client) { border:1px solid var(--pub-line); color:var(--pub-ink) !important; background:transparent !important; }
  html body .public-header .public-header-cta { background:#b90016 !important; border-color:#b90016 !important; color:#fff !important; }
  html body .public-header .public-menu-button { border-color:var(--pub-line); background:transparent; border-radius:4px; }
  html body .public-header .public-menu-button span { background:var(--pub-ink); }
  html body .public-header .lv-theme-switch { position:static !important; min-width:40px; min-height:40px; width:40px; padding:0 !important; border-radius:4px; border:1px solid var(--pub-line); color:var(--pub-ink) !important; background:transparent !important; box-shadow:none; }
  html body .public-header .lv-theme-switch span { position:absolute; width:1px; height:1px; clip-path:inset(50%); overflow:hidden; }
  @media screen { body:has(.public-header) > .lv-theme-switch { display:none !important; } }
  html body .public-header .public-nav .public-mobile-cta { display:none; }
  @media(max-width:767px) {
    html body .public-header .public-nav { display:none !important; position:absolute; inset:72px 0 auto; grid-template-columns:repeat(2,minmax(0,1fr)); background:var(--pub-bg) !important; border-bottom:1px solid var(--pub-line); max-height:calc(100dvh - 72px); overflow-y:auto; box-shadow:0 12px 24px #0002; }
    html body .public-header .public-nav.open { display:grid !important; }
    html body .public-header .public-nav a { min-height:48px !important; padding:0 24px !important; border-bottom:1px solid var(--pub-line) !important; }
    html body .public-header .public-menu-button { display:block !important; }
    html body .public-header .public-nav .public-mobile-cta { display:flex; color:var(--pub-red) !important; }
  }
  @media(max-width:650px) {
    html body .public-header .public-nav-inner { width:calc(100% - 24px) !important; gap:6px; min-height:64px !important; }
    html body .public-header .public-brand img { width:36px !important; height:36px !important; }
    html body .public-header .public-brand-copy strong { font-size:15px !important; }
    html body .public-header .public-brand-copy span { display:none; }
    html body .public-header .public-header-actions { gap:5px; }
    html body .public-header .public-header-cta,html body .public-header .public-header-client { display:none !important; }
    html body .public-header .public-header-login { width:36px; padding:0; }
    html body .public-header .public-header-login span { display:none; }
    html body .public-header .lv-theme-switch,html body .public-header .public-menu-button { width:36px; min-width:36px; }
    html body .public-header .public-nav { top:64px; }
  }

  /* Full navigation remains visible on tablets, laptops and desktops.
     Two rows avoid crowding the logo and account controls. */
  @media(min-width:768px) {
    html body .public-header .public-nav { display:flex !important; position:static !important; inset:auto !important; flex-wrap:wrap; justify-content:center; align-items:center; background:transparent !important; border:0 !important; box-shadow:none !important; overflow:visible; }
    html body .public-header .public-nav a { justify-content:center; border-bottom:0 !important; }
    html body .public-header .public-menu-button { display:none !important; }
    html body .public-header .public-nav .public-mobile-cta { display:none !important; }
    html body .public-header .public-header-cta { display:inline-flex !important; }
  }
  @media(min-width:768px) and (max-width:1399px) {
    html body .public-header .public-nav-inner { display:grid !important; grid-template-columns:minmax(0,1fr) auto; gap:0 12px; padding-top:9px; min-height:0 !important; }
    html body .public-header .public-brand { grid-column:1; grid-row:1; }
    html body .public-header .public-header-actions { grid-column:2; grid-row:1; justify-self:end; }
    html body .public-header .public-nav { grid-column:1 / -1; grid-row:2; width:100%; margin:8px 0 0; border-top:1px solid var(--pub-line) !important; }
    html body .public-header .public-nav a { min-height:46px !important; padding:0 clamp(9px,1.3vw,22px) !important; font-size:13px !important; }
    html body .public-header .public-nav a::after { bottom:6px !important; }
  }
  @media(max-width:767px) {
    html body .public-header .public-nav-inner { min-height:64px !important; }
    html body .public-header .public-nav { top:64px !important; }
  }

  html body .public-header .public-language-toggle { display:inline-flex; align-items:center; justify-content:center; min-height:40px; padding:0 8px; border:1px solid var(--pub-line); border-radius:4px; color:var(--pub-ink) !important; background:transparent; white-space:nowrap; font-size:12px; font-weight:700; }
  html body .public-header .public-language-toggle:hover { color:var(--pub-red) !important; border-color:var(--pub-red); }
  @media(max-width:650px){html body .public-header .public-language-toggle { padding:0 6px; font-size:11px; }}
  @media(max-width:360px){html body .public-header .public-brand img{width:30px !important;height:30px !important;}html body .public-header .public-brand-copy strong{font-size:13px !important;}}
`;

export default function PublicHeader({locale="en"}:{locale?:"en"|"bn"}={}) {
  const bangla=locale==="bn"; const homePath=bangla?"/bn":"/";
  const labels:Record<string,string>={"Home":"হোম","About Us":"আমাদের সম্পর্কে","Services":"সেবাসমূহ","Projects":"প্রকল্প","Map":"মানচিত্র","Team":"টিম","Feni Office":"ফেনি অফিস","Contact":"যোগাযোগ"};
  const [open, setOpen] = useState(false);

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: headerCss }} />
      <header className="public-header">
        <div className="public-nav-wrap">
          <div className="public-container public-nav-inner">
            <Link href={`${homePath}#home`} className="public-brand" onClick={() => setOpen(false)}>
              <img src="/land-view-logo.svg" alt="LAND VIEW logo" />
              <div className="public-brand-copy"><strong>LAND <em>VIEW</em></strong><span>ENGINEERS &amp; ARCHITECTS</span></div>
            </Link>
            <nav aria-label="Primary navigation" id="public-navigation" className={`public-nav ${open ? "open" : ""}`}>
              {nav.map((item) => <Link key={item.href} href={item.href.startsWith("/#")?`${homePath}${item.href.slice(1)}`:item.href} onClick={() => setOpen(false)}>{bangla?labels[item.label]||item.label:item.label}</Link>)}
              
              <Link className="public-mobile-cta" href="/client" onClick={() => setOpen(false)}>{bangla?"ক্লায়েন্ট লগইন":"Client Login"}</Link>
              <Link className="public-mobile-cta" href={`${homePath}#contact`} onClick={() => setOpen(false)}>{bangla?"প্রকল্প শুরু করুন →":"Start Your Project →"}</Link>
            </nav>
            <div className="public-header-actions">
              <a className="public-header-login" aria-label="Sign in to LAND VIEW" href="https://app.landview.com.bd/login" onClick={() => setOpen(false)}><b>↪</b><span>{bangla?"লগইন":"Login"}</span></a>
              <Link className="public-header-client" href="/client" onClick={() => setOpen(false)}>{bangla?"ক্লায়েন্ট লগইন":"Client Login"}</Link>
              <a className="public-header-cta" href={`${homePath}#contact`}>{bangla?"প্রকল্প শুরু করুন →":"Start Your Project →"}</a>
              <Link className="public-language-toggle" href={bangla?"/":"/bn"} lang={bangla?"en":"bn"} hrefLang={bangla?"en-BD":"bn-BD"} aria-label={bangla?"Switch to English":"বাংলা ভাষায় দেখুন"} onClick={()=>setOpen(false)}>{bangla?"English":"বাংলা"}</Link>
              <ThemeSwitch />
              <button type="button" className="public-menu-button" aria-controls="public-navigation" aria-label="Toggle website navigation" aria-expanded={open} onClick={() => setOpen((value) => !value)}><span /><span /><span /></button>
            </div>
          </div>
        </div>
      </header>
    </>
  );
}
