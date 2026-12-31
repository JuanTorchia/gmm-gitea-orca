import { assert, test } from 'orca/testing'
import { labelChipColors, normalizeLabelColor } from './labels'

test('normalizes label colours, and ignores ones that are not hex', () => {
  assert.equal(normalizeLabelColor('D73A4A'), '#d73a4a')
  assert.equal(normalizeLabelColor('#1d76db'), '#1d76db')
  assert.equal(normalizeLabelColor('not-a-colour'), null)
  assert.equal(normalizeLabelColor(null), null)
})

test('uses the label colour as the fill, with text that stays readable', () => {
  assert.deepEqual(labelChipColors('#fbca04'), { background: '#fbca04', text: '#1b1c1d' })
  assert.deepEqual(labelChipColors('1d76db'), { background: '#1d76db', text: '#fff' })
  assert.deepEqual(labelChipColors('#ee9900'), { background: '#ee9900', text: '#1b1c1d' })
  assert.equal(labelChipColors(null), null)
})
