import { parseMatrix, parseVector, samplesOf, sumIntoBuckets } from './series';

describe('series helpers', () => {
  it('sums series into buckets covering (start, end]', () => {
    const series = [
      { metric: {}, values: [[130, 1], [160, 2], [190, 3]] as Array<[number, number]> },
      { metric: {}, values: [[130, 10], [190, 30]] as Array<[number, number]> },
    ];
    // window (100, 190], step 30 -> 3 buckets: (100,130], (130,160], (160,190]
    expect(sumIntoBuckets(series, 100, 190, 30)).toEqual([11, 2, 33]);
  });

  it('ignores samples outside the window and non-finite values; missing buckets are 0', () => {
    const series = [
      { metric: {}, values: [[100, 5], [130, NaN], [250, 7], [190, 2]] as Array<[number, number]> },
    ];
    expect(sumIntoBuckets(series, 100, 190, 30)).toEqual([0, 0, 2]);
    expect(sumIntoBuckets([], 100, 190, 30)).toEqual([0, 0, 0]);
    expect(sumIntoBuckets([], 100, 110, 30)).toEqual([]);
  });

  it('tolerates samples that are a little earlier than the bucket edge', () => {
    const series = [{ metric: {}, values: [[129.9999999, 4]] as Array<[number, number]> }];
    expect(sumIntoBuckets(series, 100, 160, 30)).toEqual([4, 0]);
  });

  it('samplesOf keeps finite values in time order and merges series by max', () => {
    const out = samplesOf([
      { metric: {}, values: [[2, 0.2], [1, NaN], [3, 0.3]] as Array<[number, number]> },
      { metric: {}, values: [[2, 0.5]] as Array<[number, number]> },
    ]);
    expect(out).toEqual([0.5, 0.3]);
  });

  it('parses Prometheus matrices and vectors defensively', () => {
    expect(parseMatrix(undefined)).toEqual([]);
    expect(parseMatrix([{ values: [[1, '2']] }])).toEqual([{ metric: {}, values: [[1, 2]] }]);
    expect(parseVector([{ metric: { a: 'b' }, value: [1, '3'] }, { metric: {} }])).toEqual([
      { metric: { a: 'b' }, value: 3 },
    ]);
  });
});
