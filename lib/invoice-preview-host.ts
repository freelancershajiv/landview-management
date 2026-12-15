export function invoicePreviewHost(host:string|null){
  return process.env.VERCEL_ENV==="preview" &&
    process.env.VERCEL_GIT_COMMIT_REF==="fix/private-invoice-generator-d1" &&
    !!host && host.endsWith(".vercel.app") &&
    (host===process.env.VERCEL_URL || host===process.env.VERCEL_BRANCH_URL);
}
