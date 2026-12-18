import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractRegNoFromStudentEmail,
  isNamePlaceholderOrRegNo,
  resolveCandidateDisplay,
} from './candidate-label';

test('extractRegNoFromStudentEmail extracts numeric registration IDs only', () => {
  assert.equal(extractRegNoFromStudentEmail('2401020323@cgu-odisha.ac.in'), '2401020323');
  assert.equal(extractRegNoFromStudentEmail('shatarupa@cgu-odisha.ac.in'), '');
  assert.equal(extractRegNoFromStudentEmail('prof.sharma@cgu-odisha.ac.in'), '');
  assert.equal(extractRegNoFromStudentEmail(''), '');
});

test('resolveCandidateDisplay formats Name (regd no.) when distinct name exists', () => {
  const res = resolveCandidateDisplay('Rahul Kumar', '2401020323', '2401020323@cgu-odisha.ac.in');
  assert.equal(res.displayName, 'Rahul Kumar');
  assert.equal(res.regNo, '2401020323');
  assert.equal(res.formatted, 'Rahul Kumar (2401020323)');
  assert.equal(res.inlineLabel, 'Rahul Kumar · Roll No: 2401020323');
});

test('resolveCandidateDisplay never duplicates registration number as Name (regd no.)', () => {
  const res = resolveCandidateDisplay('2401020323', '2401020323', '2401020323@cgu-odisha.ac.in');
  assert.equal(res.displayName, 'Student');
  assert.equal(res.regNo, '2401020323');
  assert.equal(res.formatted, 'Student (2401020323)');
  assert.notEqual(res.formatted, '2401020323 (2401020323)');
});

test('resolveCandidateDisplay infers regNo from email when rollNo is missing or placeholder', () => {
  const res = resolveCandidateDisplay('Ananya Mishra', 'CGU-STUDENT', '2401020323@cgu-odisha.ac.in');
  assert.equal(res.formatted, 'Ananya Mishra (2401020323)');
  assert.equal(isNamePlaceholderOrRegNo('2401020323', '', '2401020323@cgu-odisha.ac.in'), true);
  assert.equal(isNamePlaceholderOrRegNo('Ananya Mishra', '2401020323', '2401020323@cgu-odisha.ac.in'), false);
});
