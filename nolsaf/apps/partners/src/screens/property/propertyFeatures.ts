export type FeatureIcon = "kitchen" | "bed" | "living" | "wifi" | "water" | "power" | "shield" | "car" | "pool" | "gym" | "cleaning" | "food" | "leaf" | "fire" | "shop" | "game" | "bath" | "tv" | "tool" | "wind" | "fridge" | "key" | "medical";
export type PropertyFeature = { id: string; label: string; icon: FeatureIcon; detail?: string };
export type FeatureGroup = { id: string; title: string; icon: FeatureIcon; features: PropertyFeature[] };
type Group = "kitchen" | "living" | "utilities" | "outdoors" | "services" | "safety" | "other";
type Definition = { label: string; group: Group; icon: FeatureIcon; aliases?: string[]; field?: string; nightlyOnly?: boolean };
const definitions: Definition[] = [
  {label:"Swimming pool",group:"outdoors",icon:"pool",aliases:["Pool"],field:"pool"},
  {label:"Sports and games",group:"outdoors",icon:"game",aliases:["Sports & games","Sports court"],field:"sportsGames"},
  {label:"24 hour security",group:"safety",icon:"shield",aliases:["24h security","24-hour security","Guard on duty, 24 hours"],field:"security24"},
  {label:"First aid kit",group:"safety",icon:"medical",aliases:["First aid"],field:"firstAid"},
  {label:"Fire extinguisher",group:"safety",icon:"fire",field:"fireExtinguisher"},
  {label:"Laundry service",group:"services",icon:"cleaning",aliases:["Laundry"],field:"laundry"},
  {label:"Cleaning service",group:"services",icon:"cleaning",field:"cleaningService"},
  {label:"Gym",group:"outdoors",icon:"gym",field:"gym"},
  {label:"Children’s play area",group:"outdoors",icon:"game",aliases:["Playground"],field:"playground"},
  {label:"Sauna",group:"outdoors",icon:"bath",field:"sauna"},
  {label:"Social hall",group:"outdoors",icon:"living",field:"socialHall"},
  {label:"On site shop",group:"outdoors",icon:"shop",aliases:["On-site shop"],field:"onSiteShop"},
  {label:"Wi-Fi",group:"living",icon:"wifi",aliases:["Free Wi-Fi","WiFi"],field:"wifi"},
  {label:"Air conditioning",group:"living",icon:"wind",aliases:["AC"],field:"ac"},
  {label:"TV",group:"living",icon:"tv",aliases:["Flat Screen TV","Television"]},
  {label:"Wardrobes",group:"living",icon:"bed",aliases:["Wardrobe"]},
  {label:"Breakfast included",group:"services",icon:"food",field:"breakfastIncluded",nightlyOnly:true},
  {label:"Breakfast available",group:"services",icon:"food",field:"breakfastAvailable",nightlyOnly:true},
  {label:"Restaurant",group:"services",icon:"food",field:"restaurant",nightlyOnly:true},
  {label:"Bar and lounge",group:"services",icon:"food",aliases:["Bar","Bar / Lounge"],field:"bar",nightlyOnly:true},
  {label:"Room service",group:"services",icon:"food",field:"roomService",nightlyOnly:true},
  {label:"Private chef",group:"services",icon:"food",field:"privateChef",nightlyOnly:true},
];
const key = (s: string) => s.toLowerCase().replace(/&/g,"and").replace(/[^a-z0-9]/g,"");
const known = new Map(definitions.flatMap(d => [d.label,...d.aliases || []].map(alias => [key(alias),d] as const)));
const enabled = (v: unknown) => v === true || v === 1 || /^(yes|true|1)$/i.test(String(v));
const nearbyPattern = /^(near\b|nearby\b|close to\b|all.weather road$)/i;
export function buildPropertyFeatures(labels: string[], services: Record<string, any>, monthly: boolean, terms: Record<string, any> = {}) {
  const groups: Record<Group, FeatureGroup> = {
    kitchen:{id:"kitchen",title:"Kitchen and dining",icon:"kitchen",features:[]},
    living:{id:"living",title:monthly?"Inside the home":"Room comfort",icon:"living",features:[]},
    utilities:{id:"utilities",title:"Water and power",icon:"power",features:[]},
    outdoors:{id:"outdoors",title:monthly?"Building and compound":"Property facilities",icon:"pool",features:[]},
    services:{id:"services",title:monthly?"Tenant services":"Guest services",icon:"cleaning",features:[]},
    safety:{id:"safety",title:"Safety and security",icon:"shield",features:[]},
    other:{id:"other",title:"Other listed features",icon:"tool",features:[]}
  };
  const seen = new Set<string>(); const nearby = new Set<string>();
  const add = (group: Group, label: string, icon: FeatureIcon, detail?: string) => { const id=key(label);if(!id||seen.has(id))return;seen.add(id);groups[group].features.push({id,label,icon,detail}); };
  const all = [...definitions.filter(d => d.field && enabled(services[d.field])).map(d => d.label), ...labels];
  for (const raw of all) {
    const label=String(raw||"").trim(); if(!label)continue;
    if(nearbyPattern.test(label)){nearby.add(label.replace(/^(near(?:by)?|close to)\s+/i,""));continue;}
    if(/^(payment:|group stay$|free cancellation$|hospital distance\b)/i.test(label)||/\bparking\b/i.test(label))continue;
    const d=known.get(key(label));
    if(d){if((monthly&&d.nightlyOnly)||(d.field&&services[d.field]===false))continue;add(d.group,d.label,d.icon,d.field==="security24"&&terms.utilities?.security ? terms.utilities.security==="INCLUDED"?"Security charge included in rent":"Security charge paid by tenant":undefined);continue;}
    if(/\b(security|guard|cctv|burglar|fence|alarm|gated|smoke detector)\b/i.test(label))add("safety",label,"shield");
    else if(/\b(water|borehole|luku|generator|solar|meter|running water|tank|fibre)\b/i.test(label))add("utilities",label,/water|borehole|tank/i.test(label)?"water":/fibre/i.test(label)?"wifi":"power");
    else if(/kitchen|cook|stove|oven|fridge|refrigerator|freezer|microwave|dining table|cutlery|kettle|sink|worktop/i.test(label))add("kitchen",label,/fridge|refrigerator|freezer/i.test(label)?"fridge":"kitchen");
    else if(/balcony|garden|courtyard|barbecue|shared|terrace/i.test(label))add("outdoors",label,"leaf");
    else if(/washing machine|laundry area/i.test(label))add("living",label,"cleaning");
    else if(/rubbish|waste collection/i.test(label))add("services",label,"cleaning");
    else if(/shower|toilet|towel|bath|toiletries|hairdryer|mirror/i.test(label))add("living",label,"bath");
    else if(/bed|mattress|wardrobe|curtain|mosquito|sofa|sitting|living|dining area|store room|servant|entrance|fan|chair|table|desk|iron|heating/i.test(label))add("living",label,/bed|mattress|wardrobe|mosquito/i.test(label)?"bed":/fan|heating/i.test(label)?"wind":/entrance/i.test(label)?"key":"living");
    else add("other",label,"tool");
  }
  const parkingTags=labels.filter(label=>/\bparking\b/i.test(label));
  const legacyParking=parkingTags.find(label=>/^(free|paid|no) parking\b/i.test(label))?.split(" ")[0].toLowerCase();
  const storedMode=String(services.parking||"").trim().toLowerCase();
  const parking=storedMode||legacyParking||(parkingTags.length?"available":"");
  if(["free","paid","no","available"].includes(parking)) {
    const spaces=Number(services.parkingSpaces);
    const savedPeriod=String(services.parkingPeriod||"").toLowerCase();
    const period=["month","day","night"].includes(savedPeriod)?savedPeriod:monthly?null:"day";
    const price=Number(services.parkingPrice);
    const coverage=services.parkingCovered===true?"Covered parking":services.parkingCovered===false?"Open parking":null;
    const detail=parking==="no"?"Not available at this property":[
      coverage,
      Number.isInteger(spaces)&&spaces>0?`${spaces} ${spaces===1?"space":"spaces"}`:null,
      parking==="free"?monthly?"Included in rent":"Included in your stay":parking==="paid"?Number.isFinite(price)&&price>0?`TSh ${price.toLocaleString("en-GB")}${period?` per ${period}`:" · rate period not listed"}`:monthly?"Monthly charge not specified":"Parking charge not specified":"Charges not specified"
    ].filter(Boolean).join(" · ");
    add("outdoors",parking==="no"?"No parking":parking==="free"?"Free parking":parking==="paid"?"Paid parking":"Parking available","car",detail);
  }
  const order:Group[]=monthly?["kitchen","living","utilities","safety","outdoors","services","other"]:["living","services","outdoors","safety","kitchen","utilities","other"];
  const result=order.map(k=>groups[k]).filter(g=>g.features.length);
  return {groups:result,count:result.reduce((sum,g)=>sum+g.features.length,0),nearby:[...nearby]};
}
