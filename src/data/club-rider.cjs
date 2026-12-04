// Authored with the in-game high-freedom rider editor. Dimensions are in metres.
module.exports = {
  "schemaVersion": 1,
  "id": "forzero-club-rider",
  "label": "橙衫俱乐部骑手",
  "class": "model",
  "rig": "shared-rider-v1",
  "palette": {
    "jersey": "#fa6936",
    "contrast": "#bf4129",
    "shorts": "#31383f",
    "graphite": "#222a2c",
    "skin": "#c58c67",
    "hair": "#302725",
    "bone": "#f1deba"
  },
  "proportions": {
    "heightScale": 1,
    "bodyWidthScale": 1,
    "bodyDepthScale": 1,
    "headWidthScale": 1,
    "headHeightScale": 1,
    "limbRadiusScale": 1,
    "handScale": 1,
    "footScale": 1,
    "neckWidthScale": 1,
    "neckLengthScale": 0.08
  },
  "headMode": "separate",
  "limbMode": "full",
  "animationProfile": "seated-soft",
  "accessories": [],
  "allowedVehicles": [
    "bike",
    "ebike",
    "chair",
    "trail"
  ],
  "bounds": {
    "width": 1.04,
    "height": 1.8,
    "depth": 0.96
  },
  "triangleBudget": 2400,
  "model": {
    "version": 1,
    "parts": [
      {
        "id": "body",
        "primitive": "ellipsoid",
        "material": "jersey",
        "anchor": "body",
        "center": [
          -0.122,
          1.24,
          0
        ],
        "size": [
          0.158,
          0.284,
          0.173
        ],
        "roll": -0.43
      },
      {
        "id": "seat_shorts",
        "primitive": "ellipsoid",
        "material": "shorts",
        "anchor": "body",
        "center": [
          -0.221,
          1.014,
          0
        ],
        "size": [
          0.141,
          0.109,
          0.156
        ],
        "roll": -0.16
      },
      {
        "id": "neck",
        "primitive": "tube",
        "material": "skin",
        "anchor": "neck",
        "from": [
          -0.017,
          1.426,
          0
        ],
        "to": [
          0.065,
          1.567,
          0
        ],
        "radius": 0.061,
        "radius2": 0.056
      },
      {
        "id": "head",
        "primitive": "ellipsoid",
        "material": "skin",
        "anchor": "head",
        "center": [
          0.078,
          1.61,
          0
        ],
        "size": [
          0.118,
          0.139,
          0.112
        ],
        "roll": -0.04
      },
      {
        "id": "short_hair",
        "primitive": "ellipsoid",
        "material": "hair",
        "anchor": "head",
        "center": [
          0.056,
          1.674,
          0
        ],
        "size": [
          0.122,
          0.091,
          0.115
        ],
        "roll": -0.19
      },
      {
        "id": "nose",
        "primitive": "bevel-box",
        "material": "skin",
        "anchor": "head",
        "center": [
          0.186,
          1.598,
          0
        ],
        "size": [
          0.051,
          0.058,
          0.046
        ],
        "roll": -0.18
      },
      {
        "id": "brow_glasses",
        "primitive": "bevel-box",
        "material": "graphite",
        "anchor": "head",
        "center": [
          0.17,
          1.637,
          0
        ],
        "size": [
          0.046,
          0.025,
          0.155
        ],
        "roll": 0.05
      },
      {
        "id": "left_yoke_inner",
        "primitive": "tube",
        "material": "bone",
        "anchor": "back",
        "from": [
          -0.2676,
          1.306,
          0
        ],
        "to": [
          -0.2355,
          1.325,
          -0.081
        ],
        "radius": 0.013,
        "radius2": 0.013
      },
      {
        "id": "left_yoke_outer",
        "primitive": "tube",
        "material": "bone",
        "anchor": "back",
        "from": [
          -0.2355,
          1.325,
          -0.081
        ],
        "to": [
          -0.1788,
          1.35,
          -0.128
        ],
        "radius": 0.013,
        "radius2": 0.012
      },
      {
        "id": "right_yoke_inner",
        "primitive": "tube",
        "material": "bone",
        "anchor": "back",
        "from": [
          -0.2676,
          1.306,
          0
        ],
        "to": [
          -0.2355,
          1.325,
          0.081
        ],
        "radius": 0.013,
        "radius2": 0.013
      },
      {
        "id": "right_yoke_outer",
        "primitive": "tube",
        "material": "bone",
        "anchor": "back",
        "from": [
          -0.2355,
          1.325,
          0.081
        ],
        "to": [
          -0.1788,
          1.35,
          0.128
        ],
        "radius": 0.013,
        "radius2": 0.012
      },
      {
        "id": "rear_pocket",
        "primitive": "bevel-box",
        "material": "contrast",
        "anchor": "back",
        "center": [
          -0.286,
          1.164,
          0
        ],
        "size": [
          0.052,
          0.09,
          0.191
        ],
        "roll": -0.37
      },
      {
        "id": "left_sleeve",
        "primitive": "tube",
        "material": "contrast",
        "anchor": "leftHand",
        "from": [
          -0.061,
          1.412,
          -0.09
        ],
        "to": [
          0.092,
          1.296,
          -0.186
        ],
        "radius": 0.077,
        "radius2": 0.058
      },
      {
        "id": "left_upper_arm",
        "primitive": "tube",
        "material": "skin",
        "anchor": "leftHand",
        "from": [
          0.092,
          1.296,
          -0.186
        ],
        "to": [
          0.155,
          1.222,
          -0.209
        ],
        "radius": 0.057,
        "radius2": 0.046
      },
      {
        "id": "left_forearm",
        "primitive": "tube",
        "material": "skin",
        "anchor": "leftHand",
        "from": [
          0.155,
          1.222,
          -0.209
        ],
        "to": [
          0.399,
          1.067,
          -0.231
        ],
        "radius": 0.049,
        "radius2": 0.03
      },
      {
        "id": "left_glove",
        "primitive": "bevel-box",
        "material": "graphite",
        "anchor": "leftHand",
        "center": [
          0.406,
          1.058,
          -0.231
        ],
        "size": [
          0.077,
          0.055,
          0.066
        ],
        "roll": -0.2
      },
      {
        "id": "left_shorts",
        "primitive": "tube",
        "material": "shorts",
        "anchor": "leftFoot",
        "from": [
          -0.226,
          1.017,
          -0.094
        ],
        "to": [
          -0.01,
          0.824,
          -0.126
        ],
        "radius": 0.093,
        "radius2": 0.07
      },
      {
        "id": "left_thigh",
        "primitive": "tube",
        "material": "skin",
        "anchor": "leftFoot",
        "from": [
          -0.01,
          0.824,
          -0.126
        ],
        "to": [
          0.042,
          0.763,
          -0.13
        ],
        "radius": 0.07,
        "radius2": 0.058
      },
      {
        "id": "left_knee",
        "primitive": "tube",
        "material": "skin",
        "anchor": "leftFoot",
        "from": [
          0.042,
          0.763,
          -0.101
        ],
        "to": [
          0.042,
          0.763,
          -0.161
        ],
        "radius": 0.056,
        "radius2": 0.054
      },
      {
        "id": "left_calf",
        "primitive": "tube",
        "material": "skin",
        "anchor": "leftFoot",
        "from": [
          0.042,
          0.763,
          -0.13
        ],
        "to": [
          -0.01,
          0.628,
          -0.124
        ],
        "radius": 0.059,
        "radius2": 0.046
      },
      {
        "id": "left_sock",
        "primitive": "tube",
        "material": "bone",
        "anchor": "leftFoot",
        "from": [
          -0.01,
          0.628,
          -0.124
        ],
        "to": [
          -0.095,
          0.543,
          -0.139
        ],
        "radius": 0.047,
        "radius2": 0.036
      },
      {
        "id": "left_shoe",
        "primitive": "bevel-box",
        "material": "graphite",
        "anchor": "leftFoot",
        "center": [
          -0.077,
          0.52,
          -0.139
        ],
        "size": [
          0.164,
          0.067,
          0.086
        ],
        "roll": -0.055
      },
      {
        "id": "right_sleeve",
        "primitive": "tube",
        "material": "contrast",
        "anchor": "rightHand",
        "from": [
          -0.061,
          1.412,
          0.09
        ],
        "to": [
          0.092,
          1.296,
          0.186
        ],
        "radius": 0.077,
        "radius2": 0.058
      },
      {
        "id": "right_upper_arm",
        "primitive": "tube",
        "material": "skin",
        "anchor": "rightHand",
        "from": [
          0.092,
          1.296,
          0.186
        ],
        "to": [
          0.155,
          1.222,
          0.209
        ],
        "radius": 0.057,
        "radius2": 0.046
      },
      {
        "id": "right_forearm",
        "primitive": "tube",
        "material": "skin",
        "anchor": "rightHand",
        "from": [
          0.155,
          1.222,
          0.209
        ],
        "to": [
          0.399,
          1.067,
          0.231
        ],
        "radius": 0.049,
        "radius2": 0.03
      },
      {
        "id": "right_glove",
        "primitive": "bevel-box",
        "material": "graphite",
        "anchor": "rightHand",
        "center": [
          0.406,
          1.058,
          0.231
        ],
        "size": [
          0.077,
          0.055,
          0.066
        ],
        "roll": -0.2
      },
      {
        "id": "right_shorts",
        "primitive": "tube",
        "material": "shorts",
        "anchor": "rightFoot",
        "from": [
          -0.226,
          1.017,
          0.094
        ],
        "to": [
          -0.01,
          0.824,
          0.126
        ],
        "radius": 0.093,
        "radius2": 0.07
      },
      {
        "id": "right_thigh",
        "primitive": "tube",
        "material": "skin",
        "anchor": "rightFoot",
        "from": [
          -0.01,
          0.824,
          0.126
        ],
        "to": [
          0.042,
          0.763,
          0.13
        ],
        "radius": 0.07,
        "radius2": 0.058
      },
      {
        "id": "right_knee",
        "primitive": "tube",
        "material": "skin",
        "anchor": "rightFoot",
        "from": [
          0.042,
          0.763,
          0.101
        ],
        "to": [
          0.042,
          0.763,
          0.161
        ],
        "radius": 0.056,
        "radius2": 0.054
      },
      {
        "id": "right_calf",
        "primitive": "tube",
        "material": "skin",
        "anchor": "rightFoot",
        "from": [
          0.042,
          0.763,
          0.13
        ],
        "to": [
          -0.01,
          0.628,
          0.124
        ],
        "radius": 0.059,
        "radius2": 0.046
      },
      {
        "id": "right_sock",
        "primitive": "tube",
        "material": "bone",
        "anchor": "rightFoot",
        "from": [
          -0.01,
          0.628,
          0.124
        ],
        "to": [
          -0.095,
          0.543,
          0.139
        ],
        "radius": 0.047,
        "radius2": 0.036
      },
      {
        "id": "right_shoe",
        "primitive": "bevel-box",
        "material": "graphite",
        "anchor": "rightFoot",
        "center": [
          -0.077,
          0.52,
          0.139
        ],
        "size": [
          0.164,
          0.067,
          0.086
        ],
        "roll": -0.055
      }
    ]
  },
  "unlock": null
};
