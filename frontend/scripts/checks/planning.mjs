/* Purpose: checks the service-plan working copy (src/portal/model/planning.js): an unedited copy follows the saved
   plan after a step or reload changes it (a cancelled plan must not still show as a draft), and an edited copy is
   kept until it is saved or discarded.
   Run with `npm run check` from frontend/. */
import assert from 'node:assert/strict';
import { mockApi } from '../mock-api.mjs';

mockApi(() => undefined);
const D = await import('../../src/portal/model/data.js');
const { workingPlan, planDirty, discardPlanDraft } = await import('../../src/portal/model/planning.js');

const plan = { id: 'pl1', title: 'Mass', time: '10:00', status: 'draft', apiStatus: 'Draft', version: 'v1', order: [] };
D.SERVICE_PLANS.push(plan);

assert.equal(workingPlan('pl1').apiStatus, 'Draft');
// the API cancels it and the reload replaces the saved plan in place: the unedited copy follows
Object.assign(plan, { status: 'cancelled', apiStatus: 'Cancelled', version: 'v2' });
assert.deepEqual([workingPlan('pl1').apiStatus, workingPlan('pl1').version], ['Cancelled', 'v2']);
// an edited copy is not thrown away by a reload
workingPlan('pl1').title = 'Mass (edited)';
assert.ok(planDirty());
plan.version = 'v3';
assert.equal(workingPlan('pl1').title, 'Mass (edited)');
discardPlanDraft();
assert.equal(workingPlan('pl1').title, 'Mass');
console.log('planning: the working copy follows the saved plan unless edited ok');
