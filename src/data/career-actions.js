// @ts-check

/** Fields authored in a gameplay node and facts that its conditions may read. */
export const careerActions = Object.freeze({
  'time-trial': Object.freeze({ parameter: 'routeCode', facts: Object.freeze(['timeMs']) }),
  courier: Object.freeze({ parameter: 'landmarkId', facts: Object.freeze(['landmarkId', 'timeMs']) }),
  travel: Object.freeze({ parameter: null, facts: Object.freeze(['mapId']) }),
});
