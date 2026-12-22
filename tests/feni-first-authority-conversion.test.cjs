const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const read=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");
test("referral attribution requires explicit consent and rejects arbitrary URLs or identifying data",async()=>{
 const {publicEnquiryAttribution}=await import("../lib/public-enquiry-attribution.mjs");
 const privacy={source_path:"/",source_referrer:null,utm_source:null,utm_medium:null,utm_campaign:null};
 for(const body of [{referralSource:"google"},{attributionConsent:"true",referralSource:"google"},{attributionConsent:true,referralSource:"person@example.com"},{attributionConsent:true,referralSource:"https://example.com/name",sourcePath:"/contact?email=private@example.com",sourceReferrer:"https://private.example/person",utmCampaign:"private"}])assert.deepEqual(publicEnquiryAttribution(body),privacy);
 assert.deepEqual(publicEnquiryAttribution({attributionConsent:true,referralSource:"facebook",sourcePath:"/bn/contact",sourceReferrer:"secret",utmCampaign:"secret"}),{...privacy,source_path:"/bn/contact",utm_source:"facebook",utm_medium:"self-reported"});
});
test("enquiry uses the existing endpoint, no raw URL attribution and no repeat submission",()=>{
 const form=read("components/public-contact-enquiry.tsx"),api=read("app/api/public/enquiry/route.ts");
 assert.match(form,/fetch\("\/api\/public\/enquiry"/);
 assert.match(form,/attributionConsent: referralSource !== ""/);
 assert.doesNotMatch(form,/document\.referrer|window\.location\.search/);
 assert.match(form,/disabled=\{submitting \|\| submitted\}/);
 assert.match(api,/insertRows\("website_leads"/);
 assert.match(api,/\.\.\.publicEnquiryAttribution\(body\)/);
 assert.doesNotMatch(api,/headers\.get\("referer"\)|body\.utmSource|body\.sourceReferrer/);
});
test("editorial drafts use bilingual real guide paths and guides link to actual enquiry form",()=>{
 const articles=read("lib/knowledge-articles.ts"),draft=read("docs/feni-first-editorial-and-review-drafts.md");
 for(const slug of ["earthquake-resistant-building-design","footing-vs-pile-foundation","soil-testing-before-building","construction-quality-checklist","residential-building-planning","building-construction-budget","coordinated-building-drawings","building-handover-document-checklist"]){
  assert.ok(articles.includes('"'+slug+'"'));
  assert.ok(draft.includes("https://www.landview.com.bd/guides/"+slug));
  assert.ok(draft.includes("https://www.landview.com.bd/bn/guides/"+slug));
 }
 assert.match(read("app/guides/[slug]/page.tsx"),/href="\/contact#project-enquiry"/);
 assert.match(draft,/no unverified review link/i);
});
