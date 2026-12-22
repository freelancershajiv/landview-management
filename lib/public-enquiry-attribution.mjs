export const enquiryReferralOptions = [
  {value:"landview-guide", en:"LAND VIEW website or guide", bn:"LAND VIEW ওয়েবসাইট বা নির্দেশিকা"},
  {value:"google", en:"Google Search or Maps", bn:"Google সার্চ বা ম্যাপ"},
  {value:"facebook", en:"Facebook", bn:"Facebook"},
  {value:"instagram", en:"Instagram", bn:"Instagram"},
  {value:"linkedin", en:"LinkedIn", bn:"LinkedIn"},
  {value:"recommendation", en:"Personal recommendation", bn:"পরিচিত ব্যক্তির সুপারিশ"},
  {value:"other", en:"Other", bn:"অন্যান্য"},
];
/** Only fixed, explicitly volunteered referral categories; never raw URLs or query parameters. */
export function publicEnquiryAttribution(body) {
  const allowedPath = body.sourcePath === "/bn/contact" ? "/bn/contact" : body.sourcePath === "/contact" ? "/contact" : "/";
  const source = body.attributionConsent === true && enquiryReferralOptions.some(option => option.value === body.referralSource) ? body.referralSource : null;
  return {source_path: allowedPath, source_referrer: null, utm_source: source, utm_medium: source ? "self-reported" : null, utm_campaign: null};
}
