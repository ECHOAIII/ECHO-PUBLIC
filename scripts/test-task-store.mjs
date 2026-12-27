import assert from "node:assert/strict";
import {saveTaskCheckpoint,getOwnedTaskCheckpoint,listOwnedTaskCheckpoints} from "../src/brain/task-store.js";
const calls=[];
const fakeDB={
 prepare(sql){return {bind(...args){return {
  async run(){calls.push({kind:"run",sql,args});return {success:true,meta:{changes:1}};},
  async first(){calls.push({kind:"first",sql,args});return {job_id:args[0],payload_json:JSON.stringify({conversationId:"conv-1",plan}),created_at:"now",updated_at:"now"};},
  async all(){calls.push({kind:"all",sql,args});return {results:[{job_id:plan.id,payload_json:JSON.stringify({conversationId:"conv-1",plan}),created_at:"now",updated_at:"now"}]};}
 };}};}
};
const plan={id:"task-1",goal:"اختبار",intent:"calculation",status:"completed",completedSteps:2,steps:[{id:"step-1",key:"compute",title:"حساب",status:"completed",result:"42",error:null}]};
const env={DB:fakeDB};
const saved=await saveTaskCheckpoint(env,"visitor-a","conv-1",plan);
assert.equal(saved.saved,true);
assert.ok(calls[0].sql.includes("ON CONFLICT(job_id) DO UPDATE"));
assert.ok(calls[0].sql.includes("background_jobs.visitor_id = excluded.visitor_id"));
const loaded=await getOwnedTaskCheckpoint(env,"visitor-a","task-1");
assert.equal(loaded.taskId,"task-1");
assert.equal(loaded.steps[0].result,"42");
assert.ok(calls[1].sql.includes("visitor_id = ?"));
const listed=await listOwnedTaskCheckpoints(env,"visitor-a",10);
assert.equal(listed.length,1);
assert.ok(calls[2].sql.includes("visitor_id = ?"));
console.log("ECHO task checkpoint storage tests passed.");
