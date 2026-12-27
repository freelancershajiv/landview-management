/** The Bangla print copy mirrors the existing English contract policy.
 * Financial identifiers, recorded counterparty/project names and user-entered
 * technical specifications are not translated or silently changed.
 */
export const banglaPackageTitles = {
  construction: "নির্মাণকাজ ও প্রকৌশল তত্ত্বাবধান",
  complete: "নির্মাণকাজ, নির্মাণসামগ্রী সরবরাহ ও প্রকৌশল তত্ত্বাবধান",
  subcontract: "নির্মাণশ্রম উপচুক্তি"
};
const firm = "LAND VIEW Architects & Engineers";
const office = "২য় তলা, এফ. রহমান এসি মার্কেট, এস.এস.কে. রোড, ফেনী সদর, ফেনী-৩৯০০, বাংলাদেশ";
const numeric = new Intl.NumberFormat("bn-BD", { numberingSystem:"beng", maximumFractionDigits:3 });
const money = new Intl.NumberFormat("bn-BD", { numberingSystem:"beng", minimumFractionDigits:2, maximumFractionDigits:2 });
const dateFormat = new Intl.DateTimeFormat("bn-BD", { timeZone:"Asia/Dhaka", calendar:"gregory", numberingSystem:"beng", day:"numeric", month:"long", year:"numeric" });
const monthFormat = new Intl.DateTimeFormat("bn-BD", { timeZone:"UTC", calendar:"gregory", numberingSystem:"beng", month:"long", year:"numeric" });
const day = value => dateFormat.format(new Date(value+"T00:00:00Z"));
const number = value => numeric.format(value);
const range = (start,end) => day(start)+" থেকে "+day(end);
const taka = amount => "৳ "+money.format(amount);
const scopeText = {
  construction: "ল্যান্ড ভিউ সম্মত নির্মাণকাজ সম্পাদন ও প্রকৌশল তত্ত্বাবধান করবে। স্থায়ী নির্মাণসামগ্রী মালিক সরবরাহ করবেন। নকশা, অনুমোদন ফি ও পৃথকভাবে চুক্তিবদ্ধ সেবা স্পষ্টভাবে অন্তর্ভুক্ত না থাকলে এ চুক্তির বাইরে থাকবে।",
  complete: "ল্যান্ড ভিউ সম্মত নির্মাণকাজ সম্পাদন, উক্ত কাজের জন্য প্রয়োজনীয় সকল নির্মাণসামগ্রী সরবরাহ এবং প্রকৌশল তত্ত্বাবধান করবে। নকশা, অনুমোদন ফি ও পৃথকভাবে চুক্তিবদ্ধ সেবা স্পষ্টভাবে অন্তর্ভুক্ত না থাকলে এ চুক্তির বাইরে থাকবে।"
};
const materialTerms = {
  construction: "মালিক নির্ধারিত সকল নির্মাণসামগ্রী যথাসময়ে ক্রয় ও সরবরাহ করবেন। ল্যান্ড ভিউ ব্যবহারের পূর্বে দৃশ্যমান সামঞ্জস্য যাচাই, অনুপযুক্ত সামগ্রী সম্পর্কে অবহিত এবং পরিহারযোগ্য অপচয় প্রতিরোধ করবে। নির্মাণসামগ্রী ক্রয়ের ব্যয় সম্মত প্যাকেজমূল্যের অন্তর্ভুক্ত নয়।",
  complete: "ল্যান্ড ভিউ সম্মত কাজের পরিধি ও অনুমোদিত স্পেসিফিকেশন/পরিমাণ ও মূল্যতালিকা (BOQ) অনুযায়ী প্রয়োজনীয় নির্মাণসামগ্রী ক্রয়, সরবরাহ, পরিবহন ও সংরক্ষণ করবে। উক্ত সামগ্রীর ব্যয় প্যাকেজমূল্যে অন্তর্ভুক্ত। অন্তর্ভুক্ত সামগ্রীর জন্য পৃথক বিল করা যাবে না; পরিবর্তনের জন্য উভয় পক্ষের লিখিত সম্মতি প্রয়োজন।"
};
export function buildBanglaAgreement(input, project, value, source, now = new Date()) {
  const owner=input.party==="owner";
  const counterparty=owner?project.client:value.counterparty;
  const first=owner?counterparty:firm, second=owner?firm:counterparty;
  const firstRole=owner?"মালিক / গ্রাহক":"নিয়োগকারী পক্ষ · ল্যান্ড ভিউ";
  const secondRole=owner?"ল্যান্ড ভিউ · কার্যসম্পাদনকারী পক্ষ":"শ্রম ঠিকাদার";
  const work=input.kind==="slab"?"ছাদভিত্তিক / কাঠামোগত নির্মাণকাজ":"মাসভিত্তিক ফিনিশিং কাজ";
  const period=input.kind==="slab"?input.unit:monthFormat.format(new Date(input.unit+"-01T00:00:00Z"));
  const packageTitle=banglaPackageTitles[input.packageType];
  const materials=owner?materialTerms[input.packageType]:
    input.materials==="engaging"?first+" সম্মত নির্মাণসামগ্রী সরবরাহ করবে।":
    input.materials==="executing"?second+" সম্মত নির্মাণসামগ্রী সরবরাহ করবে।":"নিম্নোক্ত বিবরণ অনুযায়ী নির্মাণসামগ্রী সরবরাহের দায়িত্ব বিভাজিত হবে:";
  const terms=materials+(input.materialDetails?" "+(input.packageType==="complete"?"স্পেসিফিকেশন / BOQ: ":"বিবরণ: ")+input.materialDetails:"");
  const workScope=(owner?scopeText[input.packageType]+"\n":"")+input.scope+(input.exclusions?"\nবহির্ভূত কাজ: "+input.exclusions:"");
  const payment=input.kind==="slab"?"নির্ধারিত ছাদের সম্মত কাজ সমাপ্তি, পরিমাপ ও গ্রহণের পর এই ছাদের কাজের বিল মূল্যায়ন করা হবে।":"নির্ধারিত ক্যালেন্ডার মাসের সম্পাদিত কাজ ও সম্মত অগ্রগতি পর্যালোচনা করে ওই মাসের বিল মূল্যায়ন করা হবে।";
  const amount=taka(value.amount);
  const unbilled=input.source==="unbilled";
  const billingReference=unbilled?"প্রস্তাবিত কাজ — কোনো বিল ইস্যু হয়নি":owner?value.reference:"চুক্তি "+source.id;
  const pricing=unbilled?"প্রস্তাবিত নির্দিষ্ট মূল্য":owner?"নির্বাচিত বিলের নির্ধারিত মূল্য":number(input.quantity)+" "+source.unit+" × "+taka(source.rate);
  const description=unbilled?"প্রস্তাবিত নির্মাণকাজ":value.description;
  const due=number(input.dueDays), retention=number(input.retention), defects=number(input.defects), dates=range(input.start,input.end);
  return {
    titleProposal:"নির্মাণকাজের প্রস্তাবপত্র",
    titleDeed:"নির্মাণকাজের চুক্তিপত্র",
    printTitle:input.print==="proposal"?"নির্মাণ প্রস্তাবপত্র":input.print==="deed"?"নির্মাণ চুক্তিপত্র":"নির্মাণ প্রস্তাবপত্র ও চুক্তিপত্র",
    packageTitle, amount, billingReference,
    fields:[["ফাইল আইডি",project.code],["প্রকল্প",project.name||project.code],["অবস্থান",project.location||"পক্ষদ্বয়ের নির্ধারিত স্থান"],["কাজের একক / সময়কাল",period],["বিলের ভিত্তি",work],["প্রস্তুতের তারিখ",dateFormat.format(now)]],
    deed2Fields:[["ফাইল আইডি",project.code],["কাজের একক / সময়কাল",period],["সম্মত মূল্য",amount],["বিলের রেফারেন্স",billingReference]],
    commercialRows:[
      [input.print==="proposal"?"প্রস্তাবিত কাজের মূল্য (টাকা)":"কাজের মূল্য (টাকা)",amount],["মূল্য নির্ধারণের ভিত্তি",pricing],["বিল / চুক্তির রেফারেন্স",billingReference],
      ["উৎসের বিবরণ",description],["কাজের সময়কাল",dates],
      ["পরিশোধের সময়সীমা","কাজ গ্রহণ ও বৈধ বিলের পর "+due+" দিনের মধ্যে; সম্মত সমন্বয় সাপেক্ষে"],
      ["আটককৃত অর্থ (রিটেনশন)","এই কাজের মূল্যের "+retention+"%; গ্রহণ ও ত্রুটি সংশোধনকাল শেষে নথিভুক্ত কর্তন সাপেক্ষে ফেরত"],
      ["ত্রুটি সংশোধনকাল","কাজ গ্রহণের পর "+defects+" দিন (আইনগত দায়বদ্ধতা সীমিত না করে)"]
    ],
    offerRows:[
      ["কাজের মূল্য (টাকা)",amount],["মূল্য নির্ধারণ",pricing],["বিলের রেফারেন্স",billingReference],["কাজের সময়কাল",dates],
      ["পরিশোধ / রিটেনশন","গ্রহণ ও বৈধ বিলের পর "+due+" দিন; "+retention+"% রিটেনশন; "+defects+" দিন ত্রুটি সংশোধনকাল"]
    ],
    proposalIntro:[
      ["বরাবর: "+counterparty,input.counterpartyAddress],
      ["বিষয়: "+work+" — "+period+" সংক্রান্ত প্রস্তাব","মহোদয় / মহোদয়া,\nপারস্পরিক সম্মতি ও পৃথক চুক্তিপত্র সম্পাদন সাপেক্ষে ল্যান্ড ভিউ এই প্রকল্পের নিম্নোক্ত প্রস্তাব উপস্থাপন করছে।"],
      ["কাজের পরিধি",workScope]
    ],
    proposalAfterTable:[
      ["নির্মাণসামগ্রী সরবরাহের দায়িত্ব",terms],
      ["গ্রহণ ও কার্যকারিতা","এটি বিল, অর্থপ্রাপ্তির রসিদ, কাজের প্রত্যয়ন বা কাজ শুরুর বাধ্যতামূলক নির্দেশ নয়। পক্ষদ্বয় চুক্তিপত্র সম্পাদন ও প্রয়োজনীয় আনুষ্ঠানিকতা সম্পন্ন করার পরই কাজ শুরু হবে।"]
    ],
    deedIntro:[
      ["১. চুক্তিবদ্ধ পক্ষদ্বয়",first+" ("+firstRole+")\nঠিকানা: "+(owner?input.counterpartyAddress:office)+"\n\n"+second+" ("+secondRole+")\nঠিকানা: "+(owner?office:input.counterpartyAddress)],
      ["২. কাজ ও পরিধি",workScope]
    ],
    deedAfterTable:[
      ["৩. নির্মাণসামগ্রী ও অন্যান্য সম্পদ",terms],
      ["৪. বিল পরিশোধ ও পরিমাপ",payment+" কেবল নির্ধারিত কাজের একক বা সময়কালের মূল্য এ চুক্তিতে অন্তর্ভুক্ত। পূর্ববর্তী পরিশোধ ও অগ্রিম বিদ্যমান বিলিং/হিসাবখাতায় সমন্বয় হবে। উল্লিখিত রেফারেন্স মূল বিল/চুক্তি শনাক্ত করে; এটি অতিরিক্ত চার্জ নয়। একই কাজের জন্য দ্বৈত বিল করা যাবে না।"]
    ],
    deed2Sections:[
      [owner?"৫. প্রকৌশল তত্ত্বাবধান ও কাজের মান":"৫. কাজের মান ও সাইট নিয়ন্ত্রণ",
       (owner?"ল্যান্ড ভিউ সম্মত নির্মাণকাজ তত্ত্বাবধান, অনুমোদিত নকশা ও স্পেসিফিকেশন অনুযায়ী কাজ যাচাই, পরিদর্শন সমন্বয় এবং উপকরণ বা কাজের মানের বিচ্যুতি নথিভুক্ত করবে। ":"কার্যসম্পাদনকারী পক্ষ অনুমোদিত নকশা, স্পেসিফিকেশন ও সাইট প্রকৌশলীর বৈধ নির্দেশনা অনুসরণ করবে। ")+"সম্পন্ন কাজ সুরক্ষিত রাখতে হবে এবং সম্মত সময়ে নিজের দায়ভুক্ত ত্রুটি সংশোধন করতে হবে। প্রয়োজনীয় পরিদর্শনের আগে আড়াল হয়ে যাবে এমন কাজ ঢেকে ফেলা যাবে না।"],
      ["৬. নিরাপত্তা ও শ্রমিক ব্যবস্থাপনা","প্রত্যেক পক্ষ সাইটের নিরাপত্তা, শ্রমিক, মজুরি ও বিধিবদ্ধ দায়িত্ব পালন করবে। কার্যসম্পাদনকারী পক্ষ দক্ষ তত্ত্বাবধান, নিরাপদ কর্মপদ্ধতি এবং উপযুক্ত ব্যক্তিগত সুরক্ষা সরঞ্জাম নিশ্চিত করবে। অনিরাপদ কাজ বন্ধ করে দ্রুত অবহিত করতে হবে।"],
      ["৭. পরিবর্তন, সময় ও সমাপ্তি","কাজের পরিধি, মূল্য বা কর্মসূচির পরিবর্তন বাস্তবায়নের পূর্বে উভয় পক্ষের লিখিত অনুমোদন প্রয়োজন। সাইটে প্রবেশ, সামগ্রী, অনুমোদন বিলম্ব বা যুক্তিসঙ্গত নিয়ন্ত্রণের বাইরের ঘটনার কারণে বিলম্ব নথিভুক্ত ও ন্যায্যভাবে মূল্যায়ন করতে হবে। কাজের সমাপ্তির জন্য নথিভুক্ত পরিদর্শন ও গ্রহণ প্রয়োজন।"],
      ["৮. স্থগিতকরণ, বাতিল ও বিরোধ নিষ্পত্তি","গুরুতর চুক্তিভঙ্গ হলে যেকোনো পক্ষ লিখিত নোটিশ দিয়ে সংশোধনের যুক্তিসঙ্গত সুযোগ দিতে পারবে; অনিরাপদ কাজ অবিলম্বে স্থগিত করা যাবে। যথাযথভাবে গৃহীত কাজ ও নথিভুক্ত প্রাপ্য অর্থের নিষ্পত্তি হবে, দ্বৈত বিল ছাড়া। প্রথমে পারস্পরিক আলোচনায় সমাধান করা হবে; অনিষ্পন্ন বিরোধ বাংলাদেশের আইন অনুযায়ী উপযুক্ত এখতিয়ারসম্পন্ন কর্তৃপক্ষ বা আদালতে নিষ্পত্তি হবে।"],
      ["৯. চুক্তি সম্পাদন ও ঘোষণা","স্বাক্ষরের মাধ্যমে উভয় পক্ষ নিশ্চিত করছে যে তারা সম্মত কাজের পরিধি, মূল্য, পরিশোধের ভিত্তি ও শর্তাবলি পড়ে বুঝেছে, স্বাক্ষরের ক্ষমতা রাখে এবং স্বেচ্ছায় চুক্তিবদ্ধ হচ্ছে। চুক্তি সম্পাদন ও আইনগতভাবে প্রয়োজনীয় আনুষ্ঠানিকতা সম্পন্ন হলে এটি কার্যকর হবে। দুটি অভিন্ন কপিতে স্বাক্ষর করতে হবে; প্রত্যেক পক্ষ একটি কপি রাখবে। প্রযোজ্য আইনগত অধিকার অক্ষুণ্ণ থাকবে।"]
    ],
    proposalSignatures:["ল্যান্ড ভিউ-এর পক্ষে","প্রাপ্তি স্বীকারকারী · "+counterparty],
    deedSignatures:[firstRole+" · "+first,secondRole+" · "+second],
  };
}
