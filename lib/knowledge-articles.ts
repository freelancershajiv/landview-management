import type { PublicLocale } from "./public-navigation";

type Copy = { title: string; summary: string; sections: { heading: string; text: string }[] };
export type KnowledgeArticle = { slug: string; service: string; category: {en:string;bn:string}; en: Copy; bn: Copy };
export const knowledgeArticles: KnowledgeArticle[] = [
  {
    slug: "earthquake-resistant-building-design", service: "structural-design", category: {en:"Structural engineering",bn:"কাঠামোগত প্রকৌশল"},
    en: {title:"Earthquake-resistant building design in Feni",summary:"What building owners should discuss with their structural engineer before construction.",sections:[
      {heading:"Start with the entire structural system",text:"Earthquake resistance depends on how the whole building responds to shaking, not simply on larger columns or more reinforcing steel. Building configuration, the lateral-force-resisting system, foundation conditions and connections need to be considered together. Ask how forces travel from the floors through the structure into the ground."},
      {heading:"Coordinate architectural and structural decisions",text:"An open ground floor, changes in column alignment and irregular building shapes can affect the structural response. Review parking, stairs, lift openings and future expansion early with the design team. A qualified engineer must assess the actual building against applicable requirements, including the Bangladesh National Building Code (BNBC)."},
      {heading:"Do not change reinforcement on site",text:"Confirm that reinforcement, lap locations, anchorage, concrete quality and inspection arrangements follow the approved drawings. Refer proposed changes to the responsible engineer before construction proceeds. Earthquake-resistant design reduces risk; it cannot guarantee that a building will be undamaged."}
    ]},
    bn:{title:"ফেনীতে ভূমিকম্প সহনশীল ভবনের নকশা",summary:"নির্মাণের আগে স্ট্রাকচারাল ইঞ্জিনিয়ারের সঙ্গে ভবনমালিকের যে বিষয়গুলো আলোচনা করা উচিত।",sections:[
      {heading:"সম্পূর্ণ কাঠামো বিবেচনা করুন",text:"ভূমিকম্প সহনশীলতা শুধু বড় কলাম বা বেশি রডের ওপর নির্ভর করে না। ভবনের আকৃতি, পার্শ্বীয় বল প্রতিরোধ ব্যবস্থা, মাটি, ভিত্তি ও সংযোগ একসঙ্গে বিবেচনা করতে হয়। ফ্লোর থেকে ভিত্তি হয়ে মাটিতে বল কীভাবে পৌঁছায়, তা প্রকৌশলীর কাছে জানতে চান।"},
      {heading:"স্থাপত্য ও কাঠামোগত নকশার সমন্বয়",text:"খোলা নিচতলা, কলামের অবস্থানের পরিবর্তন ও অনিয়মিত আকৃতি কাঠামোর আচরণে প্রভাব ফেলতে পারে। পার্কিং, সিঁড়ি, লিফট ও ভবিষ্যৎ সম্প্রসারণের পরিকল্পনা শুরুতেই সমন্বয় করুন। প্রযোজ্য বাংলাদেশ ন্যাশনাল বিল্ডিং কোড (BNBC) অনুযায়ী যোগ্য প্রকৌশলীকে প্রকৃত ভবন মূল্যায়ন করতে হবে।"},
      {heading:"সাইটে নিজ সিদ্ধান্তে রড পরিবর্তন করবেন না",text:"অনুমোদিত নকশা অনুযায়ী রড, ল্যাপ, অ্যাঙ্করেজ, কংক্রিটের মান ও পরিদর্শন নিশ্চিত করুন। পরিবর্তনের আগে দায়িত্বপ্রাপ্ত প্রকৌশলীর অনুমোদন নিন। ভূমিকম্প সহনশীল নকশা ঝুঁকি কমায়, ক্ষয়ক্ষতি হবে না এমন নিশ্চয়তা দেয় না।"}
    ]}
  },
  {
    slug:"footing-vs-pile-foundation",service:"structural-design",category:{en:"Foundations",bn:"ভিত্তি"},
    en:{title:"Footing or pile foundation? A building owner's guide",summary:"Why foundation selection depends on soil, settlement and structural loads, not only the number of floors.",sections:[
      {heading:"Compare the ground conditions",text:"Shallow foundations may be feasible where suitable soil can support the design loads with acceptable settlement. Piles can transfer loads to deeper soil through shaft resistance and/or end bearing. The correct choice depends on soil investigation and engineering analysis, not a fixed floor-count rule."},
      {heading:"Check settlement as well as bearing capacity",text:"A foundation must be evaluated for the relevant load cases, total and differential settlement, groundwater, adjacent construction and practical installation constraints. A preliminary estimate cannot establish safe pile lengths, diameters or footing sizes."},
      {heading:"Compare complete construction costs",text:"Ask for a comparison covering excavation, concrete, reinforcement, equipment, testing, site access and construction programme. Agree the foundation design and inspection requirements before hiring a piling or excavation contractor."}
    ]},
    bn:{title:"ফুটিং না পাইল ফাউন্ডেশন—কোনটি উপযুক্ত?",summary:"শুধু তলার সংখ্যা নয়; মাটি, বসতি ও কাঠামোর ভার অনুযায়ী ভিত্তি নির্বাচন করতে হয়।",sections:[
      {heading:"মাটির অবস্থা যাচাই করুন",text:"উপযুক্ত মাটি গ্রহণযোগ্য সেটেলমেন্টসহ ভবনের ভার বহন করতে পারলে অগভীর ভিত্তি ব্যবহার সম্ভব হতে পারে। পাইল শ্যাফটের ঘর্ষণ ও প্রান্তের প্রতিরোধের মাধ্যমে গভীর স্তরে ভার পৌঁছাতে পারে। সয়েল টেস্ট ও প্রকৌশল বিশ্লেষণের ভিত্তিতে সিদ্ধান্ত নিতে হবে।"},
      {heading:"ভার বহনক্ষমতার সঙ্গে সেটেলমেন্ট",text:"লোড, মোট ও অসম সেটেলমেন্ট, ভূগর্ভস্থ পানি, পাশের ভবন এবং নির্মাণপদ্ধতি মূল্যায়ন জরুরি। প্রাথমিক হিসাব দিয়ে নিরাপদ পাইলের দৈর্ঘ্য, ব্যাস বা ফুটিংয়ের মাপ নির্ধারণ করা যায় না।"},
      {heading:"সম্পূর্ণ নির্মাণ ব্যয় তুলনা করুন",text:"খনন, কংক্রিট, রড, যন্ত্রপাতি, পরীক্ষা, সাইটে প্রবেশ ও সময়সূচি বিবেচনা করুন। ঠিকাদার নিয়োগের আগে ভিত্তির নকশা ও পরিদর্শনের শর্ত চূড়ান্ত করুন।"}
    ]}
  },
  {
    slug:"soil-testing-before-building",service:"soil-test",category:{en:"Site investigation",bn:"মাটি পরীক্ষা"},
    en:{title:"Why soil testing matters before building in Feni",summary:"How a geotechnical investigation informs foundation planning and reduces avoidable uncertainty.",sections:[
      {heading:"Every plot needs site-specific assessment",text:"Nearby buildings or a neighbour's soil report cannot establish the conditions under your plot. Fill, groundwater and soil layers can vary within a small area. Provide the intended building use, layout and anticipated loads so the investigation can be scoped appropriately."},
      {heading:"Read the report with the engineer",text:"Borehole logs, field test results, laboratory results, groundwater observations and recommendations help the design team assess foundation options. A single SPT number is not a complete foundation recommendation."},
      {heading:"Use the results before finalising design",text:"Share the report with the structural engineer before foundation drawings and pricing are finalised. If conditions encountered during excavation differ from the report, stop the affected work and obtain a professional review."}
    ]},
    bn:{title:"ফেনীতে ভবন নির্মাণের আগে সয়েল টেস্ট কেন জরুরি?",summary:"মাটি পরীক্ষার তথ্য ভিত্তি পরিকল্পনা ও নির্মাণের অনিশ্চয়তা কমাতে সহায়তা করে।",sections:[
      {heading:"নিজ জমির মাটি মূল্যায়ন করুন",text:"পাশের ভবন বা প্রতিবেশীর সয়েল রিপোর্ট দিয়ে আপনার জমির অবস্থা নিশ্চিত করা যায় না। অল্প দূরত্বেও ভরাট মাটি, পানির স্তর ও মাটির স্তর ভিন্ন হতে পারে। ভবনের ব্যবহার, পরিকল্পনা ও সম্ভাব্য ভার জানিয়ে তদন্তের পরিধি নির্ধারণ করুন।"},
      {heading:"প্রকৌশলীর সঙ্গে রিপোর্ট পর্যালোচনা",text:"বোরহোল লগ, মাঠ ও ল্যাব পরীক্ষার ফল, ভূগর্ভস্থ পানি ও সুপারিশ ভিত্তি নির্বাচনে সহায়তা করে। শুধু একটি SPT মান সম্পূর্ণ ভিত্তি সুপারিশ নয়।"},
      {heading:"চূড়ান্ত নকশার আগে ফলাফল ব্যবহার করুন",text:"ভিত্তির ড্রয়িং ও ব্যয় চূড়ান্ত করার আগে স্ট্রাকচারাল ইঞ্জিনিয়ারকে রিপোর্ট দিন। খননের সময় রিপোর্টের সঙ্গে অমিল দেখা গেলে সংশ্লিষ্ট কাজ বন্ধ রেখে পেশাদার পর্যালোচনা নিন।"}
    ]}
  },
  {
    slug:"construction-quality-checklist",service:"site-supervision",category:{en:"Construction",bn:"নির্মাণ"},
    en:{title:"Common construction mistakes and quality checks",summary:"Practical questions for owners before concrete casting and during site supervision.",sections:[
      {heading:"Use the latest approved drawings",text:"Before work starts, confirm that the site team has the current drawings and knows which revision is approved. Check dimensions and service openings against coordinated drawings. Record discrepancies and resolve them with the design team rather than improvising."},
      {heading:"Arrange inspection before covering work",text:"Reinforcement placement, cover, formwork, embedded services and concrete preparation should be checked at the agreed inspection stages. Record inspection findings and approved corrections before casting. Follow the project's specified materials, testing, placement and curing procedures."},
      {heading:"Keep a site record",text:"Maintain dated photographs, delivery and test records, site observations and written approvals for changes. Define who can authorise changes and when the supervising engineer must attend. This helps prevent misunderstandings and supports later maintenance."}
    ]},
    bn:{title:"নির্মাণের সাধারণ ভুল ও গুণগত মান যাচাই",summary:"ঢালাইয়ের আগে এবং সাইট তদারকির সময় ভবনমালিকের প্রয়োজনীয় প্রশ্ন।",sections:[
      {heading:"সর্বশেষ অনুমোদিত ড্রয়িং ব্যবহার",text:"সাইটে কোন রিভিশনের ড্রয়িং অনুমোদিত তা নিশ্চিত করুন। মাপ ও সার্ভিসের ওপেনিং সমন্বিত ড্রয়িং অনুযায়ী যাচাই করুন। অমিল হলে নিজে পরিবর্তন না করে নকশা দলের সঙ্গে সমাধান করুন।"},
      {heading:"কাজ ঢেকে ফেলার আগে পরিদর্শন",text:"রডের অবস্থান, কভার, ফর্মওয়ার্ক, এমবেডেড সার্ভিস ও ঢালাইয়ের প্রস্তুতি নির্ধারিত পর্যায়ে পরীক্ষা করুন। ঢালাইয়ের আগে পর্যবেক্ষণ ও অনুমোদিত সংশোধন নথিভুক্ত করুন। প্রকল্পের নির্ধারিত উপকরণ, পরীক্ষা, ঢালাই ও কিউরিং পদ্ধতি অনুসরণ করুন।"},
      {heading:"সাইটের রেকর্ড রাখুন",text:"তারিখসহ ছবি, সরবরাহ ও পরীক্ষার রেকর্ড, পরিদর্শন এবং পরিবর্তনের লিখিত অনুমোদন সংরক্ষণ করুন। কে পরিবর্তন অনুমোদন করবেন ও কখন প্রকৌশলীর উপস্থিতি দরকার তা আগে নির্ধারণ করুন।"}
    ]}
  },
  {
    slug:"residential-building-planning",service:"architectural-design",category:{en:"Architecture",bn:"স্থাপত্য"},
    en:{title:"Residential building planning in Feni",summary:"A practical brief for better floor plans, ventilation, daylight and everyday use.",sections:[
      {heading:"Write the family's requirements",text:"List household members, bedrooms, privacy needs, accessibility, parking, storage and future changes. Decide which spaces are essential and which can be flexible. Establish the plot boundaries and access before comparing layouts."},
      {heading:"Plan light, air and circulation",text:"Consider window orientation, privacy from neighbouring buildings, cross-ventilation opportunities, shading and movement through the home. Coordinate wet areas, stairs, structure and service routes early; a beautiful plan should also be practical to build and maintain."},
      {heading:"Check approval constraints before committing",text:"Have the design team establish the applicable land-use, setbacks, building height, access and other requirements with the relevant authority. Finalise the brief and coordinated design before ordering materials. A preliminary sketch is not an approved construction drawing."}
    ]},
    bn:{title:"ফেনীতে আবাসিক ভবনের পরিকল্পনা",summary:"কার্যকর ফ্লোর প্ল্যান, আলো-বাতাস ও দৈনন্দিন ব্যবহারের জন্য প্রাথমিক চাহিদাপত্র।",sections:[
      {heading:"পরিবারের চাহিদা লিখে রাখুন",text:"পরিবারের সদস্য, শয়নকক্ষ, গোপনীয়তা, চলাচলের সুবিধা, পার্কিং, স্টোর ও ভবিষ্যৎ পরিবর্তনের চাহিদা লিখুন। কোন স্থান অপরিহার্য ও কোনটি নমনীয় তা ঠিক করুন। প্ল্যান তুলনার আগে জমির সীমানা ও প্রবেশপথ নিশ্চিত করুন।"},
      {heading:"আলো, বাতাস ও চলাচল পরিকল্পনা",text:"জানালার দিক, প্রতিবেশী ভবন থেকে গোপনীয়তা, প্রাকৃতিক বায়ু চলাচল, ছায়া ও ঘরের অভ্যন্তরীণ চলাচল বিবেচনা করুন। বাথরুম, সিঁড়ি, কাঠামো ও সার্ভিস লাইন শুরুতেই সমন্বয় করুন।"},
      {heading:"অনুমোদনের শর্ত যাচাই করুন",text:"প্রযোজ্য ভূমি ব্যবহার, সেটব্যাক, উচ্চতা, প্রবেশপথ ও অন্যান্য শর্ত সংশ্লিষ্ট কর্তৃপক্ষের সঙ্গে নকশা দলকে যাচাই করতে দিন। উপকরণ কেনার আগে সমন্বিত নকশা চূড়ান্ত করুন। প্রাথমিক স্কেচ অনুমোদিত নির্মাণ ড্রয়িং নয়।"}
    ]}
  },
  {
    slug:"building-construction-budget",service:"estimate-costing",category:{en:"Budget planning",bn:"ব্যয় পরিকল্পনা"},
    en:{title:"How to plan a building construction budget in Feni",summary:"Build a realistic budget from quantities, scope and current local quotations instead of a single square-foot rate.",sections:[
      {heading:"Define what the budget includes",text:"Separate structural works, finishes, building services, site preparation, external works, professional fees, approvals and testing. State whether quoted rates include labour, materials, transport, wastage and taxes where applicable. Excluded items must be visible in the budget."},
      {heading:"Prepare a quantity-based estimate",text:"A bill of quantities based on coordinated drawings is a stronger basis for pricing than a broad rate per square foot. Obtain current quotations for major materials and labour, and update the estimate when the design or market prices change."},
      {heading:"Plan cash flow and contingency",text:"Arrange a construction-stage cash-flow plan and a contingency proportionate to unresolved scope and uncertainty. Compare contractor quotations on equivalent specifications and quantities. A preliminary budget is not a fixed contract price or a guarantee of final cost."}
    ]},
    bn:{title:"ফেনীতে ভবন নির্মাণের বাজেট কীভাবে পরিকল্পনা করবেন?",summary:"শুধু প্রতি বর্গফুটের দর নয়; পরিমাণ, কাজের পরিধি ও বর্তমান স্থানীয় দর দিয়ে বাস্তবসম্মত বাজেট করুন।",sections:[
      {heading:"বাজেটে কী অন্তর্ভুক্ত তা নির্ধারণ",text:"কাঠামো, ফিনিশিং, বিল্ডিং সার্ভিস, সাইট প্রস্তুতি, বাইরের কাজ, পেশাদার ফি, অনুমোদন ও পরীক্ষার খরচ আলাদা করুন। দরে শ্রম, উপকরণ, পরিবহন, অপচয় ও প্রযোজ্য কর অন্তর্ভুক্ত কি না লিখুন। বাদ পড়া কাজ স্পষ্ট রাখুন।"},
      {heading:"পরিমাণভিত্তিক এস্টিমেট তৈরি",text:"সমন্বিত ড্রয়িং থেকে প্রস্তুত BOQ সাধারণ বর্গফুট দরের চেয়ে দর নির্ধারণের ভালো ভিত্তি। প্রধান উপকরণ ও শ্রমের বর্তমান দর সংগ্রহ করুন। নকশা বা বাজারদর পরিবর্তিত হলে এস্টিমেট হালনাগাদ করুন।"},
      {heading:"ক্যাশ ফ্লো ও অনিশ্চয়তার জন্য বরাদ্দ",text:"নির্মাণ পর্যায় অনুযায়ী নগদ অর্থের পরিকল্পনা ও অনিশ্চয়তার ভিত্তিতে অতিরিক্ত বরাদ্দ রাখুন। সমমানের স্পেসিফিকেশন ও পরিমাণে ঠিকাদারের দর তুলনা করুন। প্রাথমিক বাজেট চূড়ান্ত চুক্তিমূল্য বা শেষ খরচের নিশ্চয়তা নয়।"}
    ]}
  }
];
export const knowledgePath = (slug?: string, locale: PublicLocale = "en") => (locale === "bn" ? "/bn" : "") + "/guides" + (slug ? "/" + slug : "");
export const getKnowledgeArticle = (slug:string) => knowledgeArticles.find(a=>a.slug===slug);
export const knowledgeReference = "https://www.dpp.gov.bd/bgpress/index.php/document/get_extraordinary/39201";
