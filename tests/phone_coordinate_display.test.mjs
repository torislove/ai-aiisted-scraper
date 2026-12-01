import assert from 'node:assert/strict';
import {
  classifyPhone,
  formatLeadPhone,
  getAllDisplayPhones,
  getDisplayPhone,
  isCoordinateLikePhone
} from '../client/src/utils/phoneClassify.js';
import {
  classifyPhone as classifyMasterPhone,
  formatLeadPhone as formatMasterLeadPhone,
  getAllDisplayPhones as getMasterDisplayPhones,
  getDisplayPhone as getMasterDisplayPhone,
  isCoordinateLikePhone as isMasterCoordinateLikePhone
} from '../master/src/utils/phoneClassify.js';

const coordinateValues = [
  '14.037 14.743 12.4',
  '17.4435,78.3772',
  '17.4435, 78.3772, 500002',
  '12.9716 77.5946',
  '17.356455099999998,78.4740351'
];

for (const value of coordinateValues) {
  for (const api of [
    { classifyPhone, formatLeadPhone, getAllDisplayPhones, getDisplayPhone, isCoordinateLikePhone },
    { classifyPhone: classifyMasterPhone, formatLeadPhone: formatMasterLeadPhone, getAllDisplayPhones: getMasterDisplayPhones, getDisplayPhone: getMasterDisplayPhone, isCoordinateLikePhone: isMasterCoordinateLikePhone }
  ]) {
    assert.equal(api.isCoordinateLikePhone(value), true, `recognize ${value}`);
    assert.equal(api.formatLeadPhone(value, 'IN'), null, `do not format ${value}`);
    assert.equal(api.formatLeadPhone(value, 'US'), null, `do not format US ${value}`);
    assert.equal(api.getDisplayPhone({ phone: value, mobilePhone: value, landlinePhone: value }), null, `do not choose ${value}`);
    assert.deepEqual(api.getAllDisplayPhones({
      country: 'IN', phone: value, mobilePhone: value, landlinePhone: value, phones: [value]
    }), { mobile: null, landline: null, primary: null, all: [] }, `do not display ${value}`);
    assert.equal(api.classifyPhone(value, 'IN').type, 'none', `do not classify ${value}`);
  }
}

const validMobile = '+1 917-689-1476';
assert.equal(getAllDisplayPhones({ country: 'US', phone: validMobile }).mobile?.display, '+1 917 689 1476');
assert.equal(getMasterDisplayPhones({ country: 'US', phone: validMobile }).mobile?.display, '+1 917 689 1476');
console.log('phone_coordinate_display: OK');
