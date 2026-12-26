// preprocessMOOResult converts solver/uploaded JSON instances and surfaces converter errors via mdInput.handleError.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

function fixture() {
  const window = new JSDOM('<!DOCTYPE html>', { runScripts: 'outside-only' }).window;
  for (const lib of ['jquery', 'd3']) window.eval(fs.readFileSync(require.resolve(lib), 'utf8'));
  const commons = path.join(__dirname, '../commons/Client');
  for (const file of ['init.js', 'ClaferAPI.js', 'model/xml_helper.js', 'model/clafer_processor.js',
                      'model/instance_converter.js', 'model/instance_processor.js', 'model/data_table.js']) {
    window.eval(fs.readFileSync(path.join(commons, file), 'utf8'));
  }
  window.eval(fs.readFileSync(path.join(__dirname, '../Client/utils/utils.js'), 'utf8'));
  const errors = [];
  const printed = [];
  const host = {
    print(text) { printed.push(text); },
    findModule(id) {
      if (id === 'mdInput') {
        return {
          handleError(response, statusText, xhr) {
            errors.push({ response, statusText, xhr });
          }
        };
      }
      throw new Error(`Unexpected module lookup: ${id}`);
    },
    storage: {
      claferJSON: {
        iModule: {
          _mName: '',
          _mDecls: [{
            tag: 'IEClafer',
            _iClafer: {
              _modifiers: { _abstract: false },
              _ident: 'A', _uid: 'A', _parentUID: 'root',
              _super: null, _reference: null, _card: [1, 1],
              _elements: [{
                tag: 'IEClafer',
                _iClafer: {
                  _modifiers: { _abstract: false },
                  _ident: 'cost', _uid: 'cost', _parentUID: 'A',
                  _super: null, _card: [1, 1], _elements: [],
                  _reference: { _ref: { _exp: { _binding: { tag: 'GlobalBind', contents: 'bv8' } } } }
                }
              }]
            }
          }, {
            tag: 'IEGoal',
            _cpexp: {
              _exp: {
                _op: 'minimize',
                _exps: [{
                  _exp: {
                    _op: '.',
                    _exps: [
                      { _exp: { _binding: { tag: 'GlobalBind', contents: 'A' } } },
                      { _exp: { _binding: { tag: 'GlobalBind', contents: 'cost' } } }
                    ]
                  }
                }]
              }
            }
          }]
        }
      },
      evolutionController: { existingData: null, existingInstancesCount: 0 },
      instanceFilter: { permaHidden: {} },
      selector: { clearSelection() {} }
    }
  };
  return { window, host, errors, printed };
}

test('preprocessMOOResult converts bitvector objectives into numeric ranges', () => {
  const { window, host, errors } = fixture();
  const instances = JSON.stringify({
    formatVersion: 2,
    elements: [{ ident: 'A', uid: 'A', declarationUid: 'A', elements: [
      { ident: 'cost', uid: 'A__cost', declarationUid: 'cost', value: { type: 'bv', width: 8, hex: '0x05', unsigned: '5' }, elements: [] }
    ] }]
  }) + '\n';
  const dt = window.preprocessMOOResult({ optimizer_instances: instances, message: 'OK' }, host);
  assert.ok(dt);
  assert.deepEqual(errors, []);
  assert.equal(dt.instanceCount, 1);
  assert.equal(dt.matrix[0]['root-A-cost'], 5);
  assert.equal(dt.displayMatrix[1]['root-A-cost'], '5');
  assert.equal(dt.objectives['root-A-cost'].minValue, 5);
  assert.equal(dt.objectives['root-A-cost'].maxValue, 5);
  window.close();
});

test('preprocessMOOResult reports converter errors via mdInput.handleError on optimize and upload', () => {
  const badPayloads = [
    JSON.stringify({ formatVersion: 2, elements: [
      { uid: 'x', declarationUid: 'a', elements: [] },
      { uid: 'x', declarationUid: 'b', elements: [] }
    ] }) + '\n',
    JSON.stringify({ formatVersion: 2, elements: [{ uid: 'x', elements: [] }] }) + '\n',
    JSON.stringify({ states: [{ elements: [] }, { elements: [] }], loop: 0 }) + '\n',
    '{\n  "formatVersion": 2,\n  "elements": []\n}\n'
  ];

  for (const payload of badPayloads) {
    const { window, host, errors } = fixture();
    const res = window.preprocessMOOResult({ optimizer_instances: payload, message: 'OK' }, host);
    assert.equal(res, false);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].statusText, 'malformed_instance');
    assert.match(errors[0].response.responseText, /Duplicate|Missing declarationUid|single-state|Invalid JSON/);
    window.close();
  }

  // Upload path (.data) preserves existing valid data when the uploaded file is invalid.
  const { window, host, errors } = fixture();
  const valid = JSON.stringify({
    formatVersion: 2,
    elements: [{ ident: 'A', uid: 'A', declarationUid: 'A', elements: [
      { ident: 'cost', uid: 'A__cost', declarationUid: 'cost', value: { type: 'bv', width: 8, hex: '0x05', unsigned: '5' }, elements: [] }
    ] }]
  }) + '\n';
  assert.ok(window.preprocessMOOResult({ optimizer_instances: valid, message: 'OK' }, host));
  const previous = host.storage.evolutionController.existingData;
  const uploadResult = window.preprocessMOOResult({
    optimizer_instances_only: true,
    optimizer_instances: '{\n  "pretty": true\n}\n',
    message: 'OK'
  }, host);
  assert.equal(uploadResult, false);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].statusText, 'malformed_instance');
  assert.strictEqual(host.storage.evolutionController.existingData, previous);
  window.close();
});
