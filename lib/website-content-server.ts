import { defaultWebsiteContent, normalizeWebsiteContent, type WebsiteContentSettings } from "@/lib/website-content";

import {selectRows} from "@/lib/supabase-data";
export async function getWebsiteContent():Promise<WebsiteContentSettings>{
 try{const [data]=await selectRows("website_content_settings");return normalizeWebsiteContent(data?.content);}
 catch{return defaultWebsiteContent;}
}
