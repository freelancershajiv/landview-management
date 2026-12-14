const {test}=require("node:test");
const assert=require("node:assert/strict");
const planner=import("../cloudflare/migration-staging/financial-planner.mjs");
test("Exact paisa arithmetic rejects sub-paisa and floating-point inputs",async()=>{
 const {paisa,decimal}=await planner;
 assert.equal(decimal(paisa("12000")-paisa("7000")-paisa("5000")),"0.00");
 assert.equal(decimal(paisa("99999999999999999.01")+paisa("0.09")),"99999999999999999.10");
 assert.throws(()=>paisa("1.001"));
 assert.throws(()=>paisa(1.23));
});
test("Invoice refresh preserves discounts, posted adjustments, allocated payments and historical snapshots",async()=>{
 const {refreshInvoice}=await planner;
 const bills=[{id:"b1",amount:"12000",discount:"7000",net_amount:"5000",status:"ISSUED"}];
 assert.deepEqual(refreshInvoice({bills,allocations:[{allocated_amount:"5000"}]}),{amount:"5000.00",paid:"5000.00",due:"0.00",status:"PAID",historicalPaidRetained:false,overpaid:false});
 const r=refreshInvoice({bills,adjustments:[{bill_id:"b1",adjustment_type:"credit note",amount:"500",status:"posted"},{bill_id:"b1",adjustment_type:"debit note",amount:"1000",status:"void"}],allocations:[{allocated_amount:"1000"}]});
 assert.equal(r.amount,"4500.00");assert.equal(r.due,"3500.00");assert.equal(r.status,"PARTIALLY PAID");
 const historical=refreshInvoice({bills:[{id:"b1",amount:"0",net_amount:"0",status:"ADJUSTED"}],historicalPaid:"100"});
 assert.equal(historical.status,"ADJUSTED");assert.equal(historical.paid,"100.00");assert.equal(historical.overpaid,true);
});
const base={projectId:"p1",category:"Engineering Bill",payment:"7500",collectible:"9000",targets:[{billId:"b1",amount:"5000"},{billId:"b2",amount:"2500"}],lines:[1,2].map(n=>({billId:"b"+n,invoiceId:"i"+n,projectId:"p1",invoiceProjectId:"p1",billCategory:"Engineering Bill",invoiceCategory:"Engineering Bill",billCode:"BILL-"+n,invoiceBillCode:"BILL-"+n,billStatus:"ISSUED",invoiceStatus:"ISSUED",allocated:"0",billNet:"5000",invoiceAmount:"5000",netAdjustment:"0"}))};
test("Split bill payment plan balances exact cents",async()=>{
 const {planTargetedPayment}=await planner;
 const r=planTargetedPayment(base);
 assert.equal(r.dryRun,true);assert.equal(r.amount,"7500.00");assert.equal(r.remainingCollectible,"1500.00");assert.deepEqual(r.allocations,[{billId:"b1",invoiceId:"i1",amount:"5000.00"},{billId:"b2",invoiceId:"i2",amount:"2500.00"}]);
});
test("Payment planner rejects cross-project, duplicate, closed, overpaid and incomplete targets",async()=>{
 const {planTargetedPayment}=await planner;
 const changes=[{collectible:"7499.99"},{targets:[{billId:"b1",amount:"5000"},{billId:"b1",amount:"2500"}]},{targets:[{billId:"b1",amount:"4999.99"},{billId:"b2",amount:"2500"}]},{lines:[{...base.lines[0],projectId:"other"},base.lines[1]]},{lines:[{...base.lines[0],invoiceStatus:"PAID"},base.lines[1]]},{lines:[{...base.lines[0],allocated:"0.01"},base.lines[1]]},{lines:[{...base.lines[0],invoiceCategory:"Other Services Bill"},base.lines[1]]},{lines:[{...base.lines[0],netAdjustment:"-0.01"},base.lines[1]]},{lines:[{...base.lines[0],createdVia:"credit note"},base.lines[1]]}];
 for(const change of changes)assert.throws(()=>planTargetedPayment({...base,...change}));
});
