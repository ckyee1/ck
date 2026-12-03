// Run: node --test tests/csv.test.ts   (from web/, Node 22.6+; kept outside src so tsc ignores the .ts import)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCsv, parseMoney } from '../src/lib/csv.ts'

test('header names are case-insensitive, rows become objects', () => {
  assert.deepEqual(parseCsv('Account,Name\nA1,Foo\n'), [{ account: 'A1', name: 'Foo' }])
})

test('quoted commas, escaped quotes, CRLF, BOM, blank lines', () => {
  const rows = parseCsv('﻿account,name\r\nA1,"Foo, ""Bar"" Sdn Bhd"\r\n\r\nA2,Baz')
  assert.deepEqual(rows, [{ account: 'A1', name: 'Foo, "Bar" Sdn Bhd' }, { account: 'A2', name: 'Baz' }])
})

test('short rows are padded, empty input gives no rows', () => {
  assert.deepEqual(parseCsv('a,b\n1'), [{ a: '1', b: '' }])
  assert.deepEqual(parseCsv(''), [])
})

test('money', () => {
  assert.equal(parseMoney('12,480.00'), 12480)
  assert.equal(parseMoney('100'), 100)
  assert.equal(parseMoney('RM 5'), null)
  assert.equal(parseMoney(''), null)
})
