// Isolated Cloudflare migration pilot. No writes; no end-user authentication.
const SCHEMA = {
  "projects": {
    "id": "uuid",
    "project_code": "text",
    "client_id": "uuid",
    "project_name": "text",
    "project_type": "text",
    "location": "text",
    "location_tag": "text",
    "plot_area": "numeric",
    "floors": "integer",
    "start_date": "date",
    "design_bill": "numeric",
    "notes": "text",
    "drive_folder_id": "text",
    "drive_folder_url": "text",
    "created_at": "timestamp with time zone",
    "updated_at": "timestamp with time zone",
    "client_name_snapshot": "text",
    "phone_number_snapshot": "text",
    "documents_folder_id": "text",
    "documents_folder_url": "text",
    "invoices_folder_id": "text",
    "invoices_folder_url": "text",
    "client_user_id": "text",
    "client_username": "text",
    "public_display": "boolean",
    "public_project_title": "text",
    "public_description": "text",
    "project_category": "text",
    "project_area_text": "text",
    "number_of_stories_text": "text",
    "cover_image_url": "text",
    "gallery_images": "text",
    "public_services": "text",
    "completion_year": "text",
    "public_display_order": "integer",
    "record_type": "text",
    "reclassified_proposal_code": "text",
    "referred_by": "text",
    "ref_contact": "text",
    "design_stage_status": "text",
    "approval_stage_status": "text",
    "supervision_stage_status": "text",
    "site_latitude": "double precision",
    "site_longitude": "double precision",
    "site_geofence_radius_m": "integer",
    "public_map_enabled": "boolean",
    "public_map_precision": "text",
    "public_map_latitude": "double precision",
    "public_map_longitude": "double precision",
    "division": "text",
    "district": "text",
    "upazila_thana": "text",
    "local_body_type": "text",
    "local_body_name": "text",
    "ward_no": "text",
    "village_area": "text",
    "road_holding": "text",
    "website_featured": "boolean",
    "website_featured_order": "integer",
    "whatsapp_updates_enabled": "boolean",
    "whatsapp_number_status": "text",
    "whatsapp_number_checked_at": "timestamp with time zone",
    "whatsapp_checked_phone": "text",
    "whatsapp_group_updates_enabled": "boolean",
    "whatsapp_group_target": "text",
    "lifecycle_phase": "text",
    "lifecycle_changed_at": "timestamp with time zone",
    "lifecycle_changed_by": "text",
    "client_email_snapshot": "text",
    "client_address_snapshot": "text",
    "site_visit_date": "date",
    "site_location_accuracy_m": "numeric",
    "site_location_captured_at": "timestamp with time zone",
    "site_notes": "text",
    "mouza": "text",
    "jl_no": "text",
    "dag_no": "text",
    "khatian_no": "text",
    "project_management_enabled": "boolean",
    "legacy_import": "boolean",
    "legacy_imported_at": "timestamp with time zone",
    "legacy_imported_by": "text",
    "source_lead_id": "uuid",
    "source_lead_code": "text"
  },
  "clients": {
    "id": "uuid",
    "client_code": "text",
    "name": "text",
    "phone_number": "text",
    "email": "text",
    "address": "text",
    "status": "text",
    "created_at": "timestamp with time zone",
    "updated_at": "timestamp with time zone",
    "client_type": "text",
    "notes": "text",
    "created_by_text": "text"
  },
  "employees": {
    "id": "uuid",
    "employee_code": "text",
    "name": "text",
    "phone_number": "text",
    "email": "text",
    "designation": "text",
    "status": "text",
    "created_at": "timestamp with time zone",
    "updated_at": "timestamp with time zone",
    "department": "text",
    "joining_date": "date",
    "public_display": "boolean",
    "public_title": "text",
    "public_bio": "text",
    "photo_url": "text",
    "linkedin_url": "text",
    "display_order": "integer"
  },
  "bills": {
    "id": "uuid",
    "bill_code": "text",
    "project_id": "uuid",
    "bill_date": "date",
    "billing_category": "text",
    "category": "text",
    "description": "text",
    "amount": "numeric",
    "discount": "numeric",
    "net_amount": "numeric",
    "status": "text",
    "notes": "text",
    "created_via": "text",
    "source_created_by": "text",
    "source_created_at": "timestamp with time zone",
    "source_updated_at": "timestamp with time zone",
    "legacy_source_id": "text",
    "idempotency_key": "text",
    "unit_price": "numeric",
    "quantity": "numeric",
    "created_at": "timestamp with time zone",
    "updated_at": "timestamp with time zone"
  },
  "invoices": {
    "id": "uuid",
    "invoice_code": "text",
    "project_id": "uuid",
    "issue_date": "date",
    "due_date": "date",
    "amount": "numeric",
    "status": "text",
    "notes": "text",
    "created_by": "uuid",
    "created_at": "timestamp with time zone",
    "updated_at": "timestamp with time zone",
    "bill_code": "text",
    "invoice_no": "text",
    "category": "text",
    "paid_amount_snapshot": "numeric",
    "due_amount_snapshot": "numeric",
    "pdf_url": "text",
    "drive_file_id": "text",
    "project_name_snapshot": "text",
    "client_name_snapshot": "text",
    "total_bill_snapshot": "numeric",
    "total_paid_snapshot": "numeric",
    "pdf_file_id": "text",
    "download_url": "text",
    "invoice_folder_url": "text",
    "source_created_by": "text",
    "source_created_at": "timestamp with time zone",
    "source_updated_at": "timestamp with time zone"
  },
  "payments": {
    "id": "uuid",
    "payment_code": "text",
    "project_id": "uuid",
    "invoice_id": "uuid",
    "payment_date": "date",
    "amount": "numeric",
    "payment_method": "text",
    "reference_no": "text",
    "notes": "text",
    "created_by": "uuid",
    "created_at": "timestamp with time zone",
    "updated_at": "timestamp with time zone",
    "deposit_account": "text",
    "payment_for": "text",
    "income_category": "text",
    "transaction_type": "text",
    "affects_business_balance": "boolean",
    "received_from": "text",
    "received_by": "text",
    "receipt_url": "text",
    "approval_status": "text",
    "approved_by": "text",
    "approved_at": "timestamp with time zone",
    "legacy_source_id": "text",
    "reviewed_by": "text",
    "reviewed_at": "timestamp with time zone",
    "review_notes": "text",
    "idempotency_key": "text",
    "status": "text",
    "decision_notes": "text",
    "decided_at": "timestamp with time zone",
    "source_created_by": "text",
    "source_created_at": "timestamp with time zone",
    "source_updated_at": "timestamp with time zone",
    "service_type": "text",
    "finance_scope": "text",
    "ledger_transaction_id": "uuid",
    "ledger_transaction_code": "text",
    "ledger_verification_status": "text",
    "ledger_verified_at": "timestamp with time zone",
    "ledger_verification_notes": "text",
    "is_legacy_manual": "boolean",
    "invoice_allocated_amount": "numeric",
    "invoice_unallocated_amount": "numeric",
    "invoice_allocation_status": "text",
    "billing_request_fingerprint": "text",
    "billing_service_targeted": "boolean",
    "billing_bill_targets": "jsonb"
  },
  "invoice_items": {
    "id": "uuid",
    "invoice_id": "uuid",
    "bill_id": "uuid",
    "bill_code": "text",
    "milestone_id": "uuid",
    "contract_service_id": "uuid",
    "service_name": "text",
    "service_key": "text",
    "billing_category": "text",
    "description": "text",
    "gross_amount": "numeric",
    "discount_amount": "numeric",
    "net_amount": "numeric",
    "sort_order": "integer",
    "created_at": "timestamp with time zone",
    "updated_at": "timestamp with time zone"
  },
  "payment_invoice_allocations": {
    "id": "uuid",
    "payment_id": "uuid",
    "payment_code": "text",
    "invoice_id": "uuid",
    "invoice_code": "text",
    "bill_id": "uuid",
    "bill_code": "text",
    "project_id": "uuid",
    "project_code": "text",
    "service_name": "text",
    "service_key": "text",
    "billing_category": "text",
    "allocated_amount": "numeric",
    "created_by": "text",
    "created_at": "timestamp with time zone",
    "manually_reassigned": "boolean"
  },
  "payment_service_allocations": {
    "id": "uuid",
    "payment_id": "uuid",
    "payment_code": "text",
    "project_id": "uuid",
    "project_code": "text",
    "billing_category": "text",
    "bill_id": "uuid",
    "bill_code": "text",
    "service_name": "text",
    "service_key": "text",
    "allocated_amount": "numeric",
    "discount_allocated": "numeric",
    "created_by": "text",
    "created_at": "timestamp with time zone"
  },
  "payment_receipts": {
    "id": "uuid",
    "receipt_code": "text",
    "payment_id": "uuid",
    "payment_code": "text",
    "project_id": "uuid",
    "project_code": "text",
    "client_name_snapshot": "text",
    "amount": "numeric",
    "allocated_amount": "numeric",
    "unallocated_amount": "numeric",
    "payment_date": "date",
    "payment_method": "text",
    "deposit_account": "text",
    "reference_no": "text",
    "notes": "text",
    "status": "text",
    "verification_token": "text",
    "receipt_path": "text",
    "issued_by": "text",
    "issued_at": "timestamp with time zone",
    "voided_by": "text",
    "voided_at": "timestamp with time zone",
    "void_reason": "text",
    "created_at": "timestamp with time zone",
    "updated_at": "timestamp with time zone"
  },
  "billing_milestones": {
    "id": "uuid",
    "contract_service_id": "uuid",
    "contract_id": "uuid",
    "project_id": "uuid",
    "project_code": "text",
    "service_name": "text",
    "service_key": "text",
    "billing_category": "text",
    "sequence_no": "integer",
    "milestone_name": "text",
    "trigger_status": "text",
    "percentage": "numeric",
    "gross_amount": "numeric",
    "discount_amount": "numeric",
    "net_amount": "numeric",
    "status": "text",
    "ready_at": "timestamp with time zone",
    "ready_by": "text",
    "bill_id": "uuid",
    "bill_code": "text",
    "issued_at": "timestamp with time zone",
    "issued_by": "text",
    "source": "text",
    "idempotency_key": "text",
    "created_at": "timestamp with time zone",
    "updated_at": "timestamp with time zone"
  },
  "project_contracts": {
    "id": "uuid",
    "project_id": "uuid",
    "project_code": "text",
    "proposal_code": "text",
    "status": "text",
    "original_gross": "numeric",
    "contract_discount": "numeric",
    "contract_net": "numeric",
    "source": "text",
    "created_by": "text",
    "created_at": "timestamp with time zone",
    "updated_at": "timestamp with time zone"
  },
  "project_contract_services": {
    "id": "uuid",
    "contract_id": "uuid",
    "project_id": "uuid",
    "project_code": "text",
    "proposal_item_code": "text",
    "service_name": "text",
    "service_key": "text",
    "billing_category": "text",
    "workflow_type": "text",
    "contract_gross": "numeric",
    "contract_discount": "numeric",
    "contract_net": "numeric",
    "start_gate": "text",
    "release_gate": "text",
    "active": "boolean",
    "created_at": "timestamp with time zone",
    "updated_at": "timestamp with time zone",
    "billing_model": "text",
    "start_gate_value": "numeric",
    "release_gate_value": "numeric"
  },
  "billing_adjustments": {
    "id": "uuid",
    "adjustment_code": "text",
    "project_id": "uuid",
    "project_code": "text",
    "bill_id": "uuid",
    "bill_code": "text",
    "mirror_bill_id": "uuid",
    "mirror_bill_code": "text",
    "contract_id": "uuid",
    "contract_service_id": "uuid",
    "service_name": "text",
    "service_key": "text",
    "billing_category": "text",
    "adjustment_type": "text",
    "amount": "numeric",
    "reason": "text",
    "notes": "text",
    "status": "text",
    "posted_by": "text",
    "posted_at": "timestamp with time zone",
    "voided_by": "text",
    "voided_at": "timestamp with time zone",
    "void_reason": "text",
    "created_at": "timestamp with time zone",
    "updated_at": "timestamp with time zone"
  },
  "billing_discount_log": {
    "id": "uuid",
    "discount_code": "text",
    "project_id": "uuid",
    "billing_category": "text",
    "amount": "numeric",
    "discount_date": "date",
    "notes": "text",
    "created_by": "text",
    "idempotency_key": "text",
    "allocations": "jsonb",
    "created_at": "timestamp with time zone"
  },
  "billing_writeoff_log": {
    "id": "uuid",
    "writeoff_code": "text",
    "project_id": "uuid",
    "billing_category": "text",
    "event_type": "text",
    "amount": "numeric",
    "effective_date": "date",
    "reason": "text",
    "notes": "text",
    "created_by": "text",
    "payment_id": "uuid",
    "idempotency_key": "text",
    "created_at": "timestamp with time zone"
  },
  "accounts": {
    "id": "uuid",
    "account_code": "text",
    "account_name": "text",
    "account_type": "text",
    "opening_balance": "numeric",
    "opening_date": "date",
    "status": "text",
    "notes": "text",
    "source_created_at": "timestamp with time zone",
    "source_updated_at": "timestamp with time zone",
    "current_balance_snapshot": "numeric",
    "currency": "text",
    "created_at": "timestamp with time zone",
    "updated_at": "timestamp with time zone"
  },
  "transactions": {
    "id": "uuid",
    "transaction_code": "text",
    "transaction_date": "date",
    "transaction_type": "text",
    "source_type": "text",
    "source_id": "text",
    "project_id": "uuid",
    "account_id": "uuid",
    "account_snapshot": "text",
    "category": "text",
    "description": "text",
    "debit": "numeric",
    "credit": "numeric",
    "reference_no": "text",
    "status": "text",
    "source_created_at": "timestamp with time zone",
    "direction": "text",
    "amount": "numeric",
    "payment_method": "text",
    "source_created_by": "text",
    "created_at": "timestamp with time zone",
    "project_code_snapshot": "text",
    "account_code_snapshot": "text",
    "service_type": "text",
    "finance_scope": "text",
    "ledger_order": "integer"
  },
  "expenses": {
    "id": "uuid",
    "expense_code": "text",
    "project_id": "uuid",
    "expense_date": "date",
    "file_id": "text",
    "project_name_snapshot": "text",
    "category": "text",
    "description": "text",
    "amount": "numeric",
    "requested_by_employee_id": "uuid",
    "requested_by_code": "text",
    "requested_at": "timestamp with time zone",
    "approval_status": "text",
    "approved_by_code": "text",
    "approved_at": "timestamp with time zone",
    "paid_to": "text",
    "payment_method": "text",
    "reference_no": "text",
    "receipt_url": "text",
    "notes": "text",
    "source_created_at": "timestamp with time zone",
    "source_created_by": "text",
    "idempotency_key": "text",
    "reference": "text",
    "status": "text",
    "reviewed_by_code": "text",
    "reviewed_at": "timestamp with time zone",
    "review_notes": "text",
    "decision_notes": "text",
    "decided_at": "timestamp with time zone",
    "created_at": "timestamp with time zone",
    "updated_at": "timestamp with time zone",
    "service_type": "text",
    "finance_scope": "text",
    "is_legacy_manual": "boolean"
  },
  "project_management_ledger": {
    "id": "uuid",
    "project_id": "uuid",
    "project_code_snapshot": "text",
    "entry_date": "date",
    "details": "text",
    "sft": "numeric",
    "rate": "numeric",
    "debit": "numeric",
    "credit": "numeric",
    "category": "text",
    "memo": "text",
    "source": "text",
    "created_by": "text",
    "created_at": "timestamp with time zone",
    "updated_at": "timestamp with time zone",
    "supplier": "text",
    "received_from": "text",
    "paid_to": "text",
    "serial_no": "bigint",
    "entry_type": "text",
    "payment_method": "text",
    "cheque_status": "text",
    "reference_no": "text",
    "bank_name": "text",
    "source_type": "text",
    "source_id": "text",
    "approval_status": "text",
    "approved_by": "text",
    "approved_at": "timestamp with time zone",
    "updated_by": "text",
    "supplier_account_id": "uuid",
    "supplier_movement_type": "text",
    "supplier_advance_applied": "numeric",
    "contractor_contract_id": "uuid"
  }
};
const ORDERS = {
  "projects": "project_code:desc,created_at:desc",
  "clients": "status:asc,name:asc,created_at:desc",
  "employees": "status:asc,employee_code:asc,created_at:asc",
  "invoices": "issue_date:desc,created_at:desc,invoice_code:desc",
  "payments": "payment_date:desc,created_at:desc,payment_code:desc",
  "bills": "bill_date:desc,created_at:desc,bill_code:desc,project_id:desc",
  "billing_discount_log": "created_at:desc",
  "billing_writeoff_log": "created_at:desc",
  "accounts": "created_at:asc",
  "transactions": "transaction_date:desc,ledger_order:desc,created_at:desc,transaction_code:desc",
  "expenses": "expense_date:desc,created_at:desc,project_id:desc",
  "project_management_ledger": "created_at:desc,updated_at:desc",
  "payment_service_allocations": "created_at:asc,payment_code:asc,bill_code:asc",
  "invoice_items": "sort_order:asc,created_at:asc,bill_code:asc",
  "payment_invoice_allocations": "created_at:asc,payment_code:asc,invoice_code:asc",
  "payment_receipts": "issued_at:desc,created_at:desc,payment_code:desc",
  "project_contracts": "project_code:desc,created_at:desc",
  "project_contract_services": "project_code:desc,created_at:asc",
  "billing_milestones": "project_code:desc,sequence_no:asc,created_at:asc",
  "billing_adjustments": "posted_at:desc,created_at:desc,project_code:desc"
};
function identifier(value) {
  if (typeof value!=="string" || !/^[a-z][a-z0-9_]*$/i.test(value)) throw new Error("Invalid identifier.");
  return '"'+value+'"';
}

function object(value) {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid filter object.");
  return value;
}

function compileRead(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid request.");
  const {action,table}=input;
  if (!["selectRows","countRows"].includes(action)) throw new Error("Read-only migration gateway.");
  if (typeof table!=="string" || !Object.hasOwn(SCHEMA,table)) throw new Error("Table not enabled for staging reads.");
  const schema=SCHEMA[table];
  const column=(name)=>{if(!Object.hasOwn(schema,name))throw new Error("Unknown column.");return identifier(name);};
  const fields=String(input.select||"*").trim()==="*"?["*"]:String(input.select).split(",").map(x=>x.trim());
  if(action==="selectRows"&&fields[0]!=="*"&&(!fields.length||new Set(fields).size!==fields.length))throw new Error("Invalid select.");
  const projection=action==="countRows"?"COUNT(*) AS count":fields.length===1&&fields[0]==="*"?"*":fields.map(column).join(", ");
  const filters=object(input.filters), inFilters=object(input.inFilters), clauses=[], params=[];
  if(Object.keys(filters).length+Object.keys(inFilters).length>25)throw new Error("Too many filters.");
  function bound(name,value) {
    if(value===null)return null;
    const type=schema[name];
    if(type==="boolean"){if(value===true||value===1||value==="true")return 1;if(value===false||value===0||value==="false")return 0;throw new Error("Invalid boolean.");}
    if(["numeric","decimal","json","jsonb","ARRAY"].includes(type))throw new Error("Complex filters not yet supported.");
    if(!["string","number"].includes(typeof value)||typeof value==="number"&&!Number.isFinite(value))throw new Error("Invalid filter value.");
    if(["integer","smallint"].includes(type)){const n=Number(value);if(!Number.isSafeInteger(n))throw new Error("Invalid integer.");return n;}
    if(type==="double precision"||type==="real"){const n=Number(value);if(!Number.isFinite(n))throw new Error("Invalid number.");return n;}
    return String(value);
  }
  for(const [name,value] of Object.entries(filters)){
    const field=column(name), v=bound(name,value);
    if(v===null)clauses.push(field+" IS NULL");else{clauses.push(field+" = ?");params.push(v);}
  }
  for(const [name,list] of Object.entries(inFilters)){
    const field=column(name);
    if(!Array.isArray(list)||list.length>5000||list.some(x=>x===null))throw new Error("Invalid list filter.");
    if(!list.length){clauses.push("0=1");continue;}
    const packed=JSON.stringify(list.map(v=>bound(name,v)));
    if(packed.length>100000)throw new Error("List filter too large.");
    clauses.push(field+" IN (SELECT value FROM json_each(?))");params.push(packed);
  }
  let sql="SELECT "+projection+" FROM "+identifier(table)+(clauses.length?" WHERE "+clauses.join(" AND "):"");
  if(action==="selectRows"){
    const order=String(input.order||ORDERS[table]||"id:asc");
    const orderParts=order.split(",").map(x=>x.trim());
    if(orderParts.length>12)throw new Error("Too many sort columns.");
    const sort=orderParts.map(x=>{
      const [name,direction="asc",...extra]=x.split(":");const field=column(name);
      if(extra.length||!["asc","desc"].includes(direction.toLowerCase()))throw new Error("Invalid sort direction.");
      if(["numeric","decimal","json","jsonb","ARRAY"].includes(schema[name]))throw new Error("Exact complex ordering not supported.");
      const expr=schema[name]==="bigint"?"CAST("+field+" AS INTEGER)":field;
      return expr+(direction.toLowerCase()==="desc"?" DESC NULLS FIRST":" ASC NULLS LAST");
    });
    if(!orderParts.some(x=>x.split(":")[0]==="id"))sort.push('"id" ASC');
    const limit=input.limit===undefined?1000:Number(input.limit),offset=input.offset===undefined?0:Number(input.offset);
    if(!Number.isSafeInteger(limit)||limit<1||limit>5000||!Number.isSafeInteger(offset)||offset<0||offset>1000000)throw new Error("Invalid pagination.");
    sql+=" ORDER BY "+sort.join(", ")+" LIMIT ? OFFSET ?";params.push(limit,offset);
  }
  return {sql,params,table};
}

function convertRows(table,rows){
  const schema=SCHEMA[table];
  return rows.map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>{
    const type=schema[key];
    if(value!==null && type==="boolean")return [key,value===1||value===true];
    if(value!==null && ["json","jsonb","ARRAY"].includes(type))return [key,typeof value==="string"?JSON.parse(value):value];
    // Preserve PostgreSQL numeric and bigint exports as decimal strings.
    return [key,value];
  })));
}

function decodePart(part) {
  if(typeof part!=="string"||!part||!/^[A-Za-z0-9_-]+$/.test(part)||part.length%4===1)throw new Error("Invalid token.");
  return Uint8Array.from(atob(part.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
}

function validateClaims(claims,env,now) {
  const team=env.VERCEL_TEAM_SLUG,project=env.VERCEL_PROJECT_NAME;
  if(!team||!project||!env.VERCEL_OWNER_ID||!env.VERCEL_PROJECT_ID||!env.OIDC_AUDIENCE)throw new Error("Gateway not configured.");
  const teamIssuer="https://oidc.vercel.com/"+team;
  if(claims.iss!==teamIssuer&&claims.iss!=="https://oidc.vercel.com")throw new Error("Invalid issuer.");
  if(claims.aud!==env.OIDC_AUDIENCE&&!(Array.isArray(claims.aud)&&claims.aud.length===1&&claims.aud[0]===env.OIDC_AUDIENCE))throw new Error("Invalid audience.");
  if(claims.sub!=="owner:"+team+":project:"+project+":environment:preview"||claims.owner_id!==env.VERCEL_OWNER_ID||claims.project_id!==env.VERCEL_PROJECT_ID||claims.environment!=="preview")throw new Error("Invalid workload.");
  if(![claims.iat,claims.nbf,claims.exp].every(Number.isSafeInteger)||claims.iat>now+5||claims.nbf>now+5||claims.exp<=now||claims.exp<=claims.iat||claims.exp-claims.iat>7260)throw new Error("Invalid token lifetime.");
  return claims.iss;
}

async function verifyOidc(authorization,env,fetcher=(url,init)=>fetch(url,init),now=Math.floor(Date.now()/1000)){
  if(typeof authorization!=="string"||!authorization.startsWith("Bearer ")||authorization.length>16000)throw new Error("Missing token.");
  const parts=authorization.slice(7).split(".");
  if(parts.length!==3)throw new Error("Invalid token.");
  const decoder=new TextDecoder("utf-8",{fatal:true});
  const header=JSON.parse(decoder.decode(decodePart(parts[0]))),claims=JSON.parse(decoder.decode(decodePart(parts[1])));
  if(header.alg!=="RS256"||typeof header.kid!=="string"||header.kid.length>256||header.crit!==undefined||header.typ!==undefined&&String(header.typ).toLowerCase()!=="jwt")throw new Error("Invalid token header.");
  const issuer=validateClaims(claims,env,now);
  // Both issuer modes are hosted by Vercel. Keep the exact issuer, audience,
  // project and environment checks above and verify the signature against an
  // actual trusted Vercel key. Never use a key URL from the incoming token.
  const endpoints=[...new Set([issuer+"/.well-known/jwks","https://oidc.vercel.com/.well-known/jwks"])];
  let reachable=false;
  for(const url of endpoints){
    try{
      const response=await fetcher(url,{redirect:"error",signal:AbortSignal.timeout(5000)});
      if(!response.ok)continue;
      const jwks=await response.json();
      if(!Array.isArray(jwks.keys))continue;
      reachable=true;
      const keys=jwks.keys.filter(k=>k.kid===header.kid&&k.kty==="RSA"&&(!k.alg||k.alg==="RS256")&&(!k.use||k.use==="sig")&&(!k.key_ops||k.key_ops.includes("verify")));
      if(keys.length!==1)continue;
      const key=await crypto.subtle.importKey("jwk",keys[0],{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
      if(await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,decodePart(parts[2]),new TextEncoder().encode(parts[0]+"."+parts[1])))return;
    }catch{ /* A second trusted key endpoint may be available. */ }
  }
  if(!reachable)throw new Error("Key service unavailable.");
  throw new Error("Invalid signature or unknown signing key.");
}

function reply(data,status=200) {
  return new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
}

async function databaseHealth(env){
    try {
      const tables=["projects","bills","invoices","payments","invoice_items","payment_invoice_allocations"];
      const expected=[154,931,931,432,931,674];
      const checks=await env.DB.batch(tables.map(t=>env.DB.prepare("SELECT COUNT(*) AS n FROM "+identifier(t))));
      const matched=checks.every((r,i)=>r.success&&r.results[0]?.n===expected[i]);
      return reply({success:matched,data:{backend:"cloudflare-d1",staging:true,readOnly:true,productionReady:false,databaseConnected:true,coreCountsMatch:matched}},matched?200:503);
    } catch {return reply({success:false,error:"Staging database validation failed."},503);}
  }
async function verifyMigrationProbe(request,env,now=Math.floor(Date.now()/1000)){
  if(typeof env.MIGRATION_PROBE_KEY!=="string"||!/^[a-f0-9]{64}$/.test(env.MIGRATION_PROBE_KEY))return false;
  const stamp=request.headers.get("x-landview-probe-time")||"";
  const signature=request.headers.get("x-landview-probe-signature")||"";
  if(!/^\d{10}$/.test(stamp)||! /^[a-f0-9]{64}$/.test(signature)||Math.abs(now-Number(stamp))>45)return false;
  const bytes=hex=>Uint8Array.from(hex.match(/../g),s=>parseInt(s,16));
  const key=await crypto.subtle.importKey("raw",bytes(env.MIGRATION_PROBE_KEY),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  return crypto.subtle.verify("HMAC",key,bytes(signature),new TextEncoder().encode("landview-migration-probe:v1\n"+stamp+"\nPOST\n/migration-probe"));
}


const INVOICE_SNAPSHOT_COLUMNS = {
  "projects": "id,project_code,project_name,client_name_snapshot,phone_number_snapshot,whatsapp_updates_enabled,whatsapp_number_status,whatsapp_checked_phone",
  "bills": "id,project_id,bill_code,billing_category,category,description,unit_price,quantity,amount,discount,net_amount,status,created_via,bill_date,created_at",
  "invoices": "id,project_id,invoice_code,invoice_no,bill_code,category,amount,status,issue_date,due_date,created_at",
  "payments": "id,project_id,payment_code,payment_date,amount,status,approval_status,transaction_type,affects_business_balance,payment_for,income_category,service_type,finance_scope,is_legacy_manual,receipt_url,payment_method,reference_no,created_at,billing_service_targeted",
  "payment_invoice_allocations": "id,payment_id,invoice_id,project_id,allocated_amount",
  "billing_adjustments": "id,project_id,bill_id,bill_code,adjustment_type,amount,status",
  "billing_writeoff_log": "id,project_id,billing_category,event_type,amount,effective_date,created_at",
  "payment_receipts": "id,receipt_code,payment_id,payment_code,project_id,amount,payment_date,payment_method,status,voided_at"
};
async function verifyInvoiceSnapshot(request,env,now=Math.floor(Date.now()/1000),integration=false){
  if(typeof env.MIGRATION_INVOICE_READ_KEY!=="string"||!/^[a-f0-9]{64}$/.test(env.MIGRATION_INVOICE_READ_KEY))return false;
  const stamp=request.headers.get("x-landview-read-time")||"";
  const signature=request.headers.get("x-landview-read-signature")||"";
  if(!/^\d{10}$/.test(stamp)||!/^[a-f0-9]{64}$/.test(signature)||Math.abs(now-Number(stamp))>45)return false;
  const bytes=hex=>Uint8Array.from(hex.match(/../g),s=>parseInt(s,16));
  const key=await crypto.subtle.importKey("raw",bytes(env.MIGRATION_INVOICE_READ_KEY),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  return crypto.subtle.verify("HMAC",key,bytes(signature),new TextEncoder().encode((integration?"landview-billing-integration:v1":"landview-invoice-snapshot:v1")+"\n"+stamp+"\nPOST\n"+(integration?"/migration-billing-integration":"/migration-invoice-snapshot")));
}
async function readInvoiceSnapshot(env,integration=false){
  const entries=Object.entries(integration?{
    ...INVOICE_SNAPSHOT_COLUMNS,
    invoice_items:"id,invoice_id,bill_id,bill_code,service_name,service_key,billing_category"
  }:INVOICE_SNAPSHOT_COLUMNS);
  const db=integration?env.INTEGRATION_DB:env.DB;
  if(!db)throw Error("Database binding unavailable.");
  const queries=entries.map(([table,columns])=>db.prepare(
    "SELECT "+columns.split(",").map(identifier).join(",")+" FROM "+identifier(table)+" ORDER BY "+identifier("id")+" ASC LIMIT 5001"
  ));
  const result=await db.batch(queries);
  if(result.length!==entries.length||result.some(r=>!r.success||!Array.isArray(r.results)||r.results.length>5000))throw new Error("Snapshot unavailable or exceeds safe bound.");
  return Object.fromEntries(entries.map(([table],i)=>[table,convertRows(table,result[i].results)]));
}

async function handleRequest(request,env){
  if(request.method!=="POST")return reply({success:false,error:"Method not allowed."},405);
  const url=new URL(request.url);
  if(url.pathname==="/migration-billing-integration"&&!url.search){
    try{if(!await verifyInvoiceSnapshot(request,env,Math.floor(Date.now()/1000),true))return reply({success:false,error:"Unauthorized."},401);}
    catch{return reply({success:false,error:"Unauthorized."},401);}
    if(env.ENABLE_INTEGRATION_SNAPSHOT!=="true")return reply({success:false,error:"Integration snapshot disabled."},403);
    try{return reply({success:true,backend:"cloudflare-d1-integration",data:await readInvoiceSnapshot(env,true)});}
    catch{return reply({success:false,error:"Integration snapshot unavailable."},503);}
  }
  if(url.pathname==="/migration-invoice-snapshot"&&!url.search){
    try{
      if(!await verifyInvoiceSnapshot(request,env))return reply({success:false,error:"Unauthorized."},401);
    }catch{return reply({success:false,error:"Unauthorized."},401);}
    if(env.ENABLE_INVOICE_SNAPSHOT!=="true")return reply({success:false,error:"Snapshot disabled."},403);
    try{return reply({success:true,data:await readInvoiceSnapshot(env)});}
    catch{return reply({success:false,error:"Staging invoice snapshot unavailable."},503);}
  }
  if(url.pathname==="/migration-probe"&&!url.search){
    try{
      if(!await verifyMigrationProbe(request,env))return reply({success:false,error:"Unauthorized."},401);
    }catch{return reply({success:false,error:"Unauthorized."},401);}
    return databaseHealth(env);
  }
  try{await verifyOidc(request.headers.get("authorization"),env);}catch(error){
    const message=error instanceof Error?error.message:"";
    if(message==="Key service unavailable.")return reply({success:false,error:"Identity key service unavailable."},502);
    if(message==="Invalid signature or unknown signing key.")return reply({success:false,error:"Signature verification failed."},403);
    if(["Invalid token header.","Invalid token."].includes(message)||error instanceof SyntaxError)return reply({success:false,error:"Malformed authentication."},400);
    return reply({success:false,error:"Unauthorized."},401);
  }
  let input;
  try{const body=await request.text();if(body.length>1048576)throw new Error("Request too large.");input=JSON.parse(body);if(!input||typeof input!=="object"||Array.isArray(input))throw new Error("Invalid body.");}catch{return reply({success:false,error:"Invalid request."},400);}
  if(input.action==="health")return databaseHealth(env);
  // Until end-user authentication and authorization are proven, expose only the
  // fixed aggregate health probe. No caller can access business records.
  if(env.ENABLE_STAGING_DATA_READS!=="true")return reply({success:false,error:"Data reads disabled during connectivity validation."},403);
  if(!["selectRows","countRows"].includes(input.action))return reply({success:false,error:"Write operations and RPCs are disabled in migration staging."},501);
  let query;
  try{query=compileRead(input);}catch(error){return reply({success:false,error:error.message},400);}
  try{
    const result=await env.DB.prepare(query.sql).bind(...query.params).all();
    if(!result.success)throw new Error("Query failed.");
    const data=input.action==="countRows"?{count:result.results[0].count}:convertRows(query.table,result.results);
    return reply({success:true,data});
  }catch{return reply({success:false,error:"Staging database query failed."},500);}
}
export { compileRead, convertRows, validateClaims, verifyOidc, verifyMigrationProbe, verifyInvoiceSnapshot, readInvoiceSnapshot, handleRequest };
export default { fetch: handleRequest };
