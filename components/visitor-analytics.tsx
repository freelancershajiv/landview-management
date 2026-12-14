"use client";

// Visitor tracking retired for the billing-only migration. Keep existing public layout fixes.
const publicMobileFixes = `
  .portfolio-page .portfolio-controls{top:84px!important}
  @media(max-width:900px){
    .portfolio-page .portfolio-controls{top:74px!important}
  }
  @media(max-width:560px){
    .public-site{overflow-x:clip!important;overflow-y:visible!important}
    .public-site .public-nav-inner{min-height:66px!important;width:min(100% - 24px,1240px)!important;gap:10px!important}
    .public-site .public-brand{gap:8px!important}
    .public-site .public-brand img{width:44px!important;height:44px!important}
    .public-site .public-brand-copy strong{font-size:13px!important;letter-spacing:.09em!important}
    .public-site .public-header-actions{gap:6px!important}
    .public-site .public-header-login,.public-site .public-menu-button{width:40px!important;height:40px!important;min-height:40px!important}
    .public-site .public-nav{top:66px!important;max-height:calc(100dvh - 66px)!important;overflow-y:auto!important}
    .public-site .lv-hero-copy{padding:38px 0 30px!important}
    .public-site .lv-eyebrow{margin-bottom:16px!important;font-size:10px!important;letter-spacing:.18em!important;line-height:1.5!important}
    .public-site .lv-hero h1{font-size:clamp(38px,12.5vw,48px)!important;line-height:.96!important;overflow-wrap:anywhere!important}
    .public-site .lv-hero-copy p{font-size:12px!important;line-height:1.65!important}
    .public-site .lv-hero-actions{margin-top:22px!important;gap:9px!important}
    .public-site .lv-hero-visual{min-height:310px!important}
    .public-site .lv-project-badge{left:14px!important;right:14px!important;bottom:14px!important;width:auto!important;max-width:none!important}
    .public-site .lv-hero-services article{min-height:82px!important;padding:16px 18px!important}
    .public-site .lv-section{padding:56px 0!important}
    .public-site .lv-section-head{gap:12px!important;margin-bottom:28px!important}
    .public-site .lv-section-head h2{font-size:clamp(30px,10vw,40px)!important;line-height:1.04!important}
    .public-site .lv-about{padding:56px 0!important}
    .public-site .lv-about-card{padding:20px!important}
    .public-site .lv-contact{padding:56px 0!important}
    .public-site .lv-footer-links{flex-wrap:wrap!important;justify-content:center!important;row-gap:10px!important}
    .portfolio-page .portfolio-controls{top:66px!important}
    .portfolio-page .portfolio-hero{padding-top:64px!important}
    .portfolio-page .portfolio-card{border-radius:12px!important}
    .portfolio-page .portfolio-copy{padding:18px!important}
  }
  @media(max-width:380px){
    .public-site .public-brand img{width:40px!important;height:40px!important}
    .public-site .public-brand-copy strong{font-size:12px!important}
    .public-site .lv-hero h1{font-size:38px!important}
    .public-site .lv-hero-visual{min-height:280px!important}
  }
`;

export default function VisitorAnalytics(){return <style>{publicMobileFixes}</style>;}
