import { describe, expect, it } from 'vitest'
import {
  predictionBucketForRuns,
  scorePredictionBucket,
} from '../../services/prediction.service.js'

describe('prediction scoring', () => {
  it.each([
    ['0-5', '0-5', 10],
    ['0-5', '6-10', 3],
    ['0-5', '11+', 0],
    ['6-10', '0-5', 3],
    ['6-10', '6-10', 10],
    ['6-10', '11+', 3],
    ['11+', '0-5', 0],
    ['11+', '6-10', 3],
    ['11+', '11+', 10],
  ])('scores predicted %s against actual %s', (predicted, actual, points) => {
    expect(scorePredictionBucket(predicted, actual)).toBe(points)
  })

  it.each([
    [0, '0-5'],
    [5, '0-5'],
    [6, '6-10'],
    [10, '6-10'],
    [11, '11+'],
  ])('maps %s actual runs to bucket %s', (runs, bucket) => {
    expect(predictionBucketForRuns(runs)).toBe(bucket)
  })
})
