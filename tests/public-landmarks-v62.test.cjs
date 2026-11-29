const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const read=p=>fs.readFileSync(p,"utf8");

const shell = read("components/public-site-shell.tsx");
const header = read("components/public-header.tsx");

test("public routes share one banner, main and contentinfo in reading order", () => {
  assert.match(shell, /<PublicHeader [^>]+\/>\s*<main id="main-content" tabIndex=\{-1\}>\{children\}<\/main>\s*<footer /);
  assert.match(read("components/public-home.tsx"), /<PublicSiteShell /);
  for (const section of ["accreditations", "case-studies", "contact", "feni", "guides", "projects", "services", "team"]) {
    assert.match(read('app/' + section + '/layout.tsx'), /components\/public-section-layout/);
  }
  assert.match(read("components/public-section-layout.tsx"), /<PublicSiteShell [^>]+>\{children\}/);
});

test("keyboard users can skip the shared navigation and focus main", () => {
  assert.match(shell, /<a className="public-skip" href="#main-content"/);
  assert.match(shell, /<main id="main-content" tabIndex=\{-1\}>/);
  assert.match(read("components/public-site-shell.css"), /a\.public-skip:focus \{ transform: none/);
});

test("primary and footer navigations have distinct labels and share link order", () => {
  assert.match(header, /aria-label="Primary navigation"/);
  assert.match(shell, /aria-label=\{bn \? "ফুটার নেভিগেশন" : "Footer navigation"\}/);
  for (const component of [header, shell]) assert.match(component, /publicNavigation\.map\(/);
});

test("V6.1 image optimizations and private cache protections survive",()=>{
  const home=read("components/public-home.tsx");
  assert.match(home,/fetchPriority="high"/);
  assert.match(home,/responsivePublicImageSet/);
  const next=read("next.config.ts");
  assert.match(next,/Cache-Control", value: "private, no-store, max-age=0"/);
});