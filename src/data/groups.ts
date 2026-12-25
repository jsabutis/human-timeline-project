// Color families for the map, one per region. Shade tells neighbors apart, hue tells region.
// Every fill holds ink text at 4.5:1 and every line reads at 3:1 (scripts/check-map-data.mjs).

export type GroupId = string

export interface Group {
  id: GroupId
  name: string
  shades: { fill: string; line: string }[]
}

export const groups: Group[] = [
  {
    id: 'north-america', name: 'North America',
    shades: [
      { fill: '#BCDAC1', line: '#17391F' },
      { fill: '#8DB79A', line: '#17391F' },
      { fill: '#CCE7CB', line: '#17391F' },
      { fill: '#84A685', line: '#17391F' },
      { fill: '#A8CBB6', line: '#17391F' },
      { fill: '#749A7D', line: '#17391F' },
      { fill: '#A8C09A', line: '#17391F' },
      { fill: '#80B19D', line: '#17391F' },
    ],
  },
  {
    id: 'mesoamerica', name: 'Mesoamerica and the Caribbean',
    shades: [
      { fill: '#F5C6A7', line: '#4D2401' },
      { fill: '#D49E72', line: '#4D2401' },
      { fill: '#FED4BE', line: '#4D2401' },
      { fill: '#C88C69', line: '#4D2401' },
      { fill: '#E0B893', line: '#4D2401' },
      { fill: '#B88159', line: '#4D2401' },
      { fill: '#E9A48E', line: '#4D2401' },
      { fill: '#C79C65', line: '#4D2401' },
    ],
  },
  {
    id: 'south-america', name: 'South America',
    shades: [
      { fill: '#DED1A1', line: '#3A3002' },
      { fill: '#B7AC6D', line: '#3A3002' },
      { fill: '#F0DCAD', line: '#3A3002' },
      { fill: '#AF9A5D', line: '#3A3002' },
      { fill: '#C7C493', line: '#3A3002' },
      { fill: '#9E8F51', line: '#3A3002' },
      { fill: '#D5B179', line: '#3A3002' },
      { fill: '#A5AA6C', line: '#3A3002' },
    ],
  },
  {
    id: 'north-africa', name: 'North Africa and the Nile',
    shades: [
      { fill: '#E5CEA8', line: '#412C00' },
      { fill: '#C0A876', line: '#412C00' },
      { fill: '#F5D9B6', line: '#412C00' },
      { fill: '#B59668', line: '#412C00' },
      { fill: '#CFC098', line: '#412C00' },
      { fill: '#A58B5B', line: '#412C00' },
      { fill: '#D9AE87', line: '#412C00' },
      { fill: '#B1A571', line: '#412C00' },
    ],
  },
  {
    id: 'west-africa', name: 'West Africa',
    shades: [
      { fill: '#C4DAAF', line: '#223803' },
      { fill: '#95B783', line: '#223803' },
      { fill: '#D5E6B9', line: '#223803' },
      { fill: '#8FA56E', line: '#223803' },
      { fill: '#ADCBA5', line: '#223803' },
      { fill: '#7D9A66', line: '#223803' },
      { fill: '#B6BE82', line: '#223803' },
      { fill: '#83B388', line: '#223803' },
    ],
  },
  {
    id: 'south-africa', name: 'East, Central and Southern Africa',
    shades: [
      { fill: '#F1C6B7', line: '#4C2314' },
      { fill: '#D09E88', line: '#4C2314' },
      { fill: '#FFD2C8', line: '#4C2314' },
      { fill: '#C18D7E', line: '#4C2314' },
      { fill: '#DEB8A3', line: '#4C2314' },
      { fill: '#B4826F', line: '#4C2314' },
      { fill: '#E0A7A2', line: '#4C2314' },
      { fill: '#C69A7B', line: '#4C2314' },
    ],
  },
  {
    id: 'west-europe', name: 'Western Europe',
    shades: [
      { fill: '#BAD3F4', line: '#163152' },
      { fill: '#92ACD6', line: '#163152' },
      { fill: '#C5E2FF', line: '#163152' },
      { fill: '#7C9FC5', line: '#163152' },
      { fill: '#B0C1E4', line: '#163152' },
      { fill: '#7491B9', line: '#163152' },
      { fill: '#8FBEDF', line: '#163152' },
      { fill: '#96A2D0', line: '#163152' },
    ],
  },
  {
    id: 'central-europe', name: 'Central, Northern and Southern Europe',
    shades: [
      { fill: '#ECC6C9', line: '#482429' },
      { fill: '#CC9D9E', line: '#482429' },
      { fill: '#F9D3DA', line: '#482429' },
      { fill: '#BB8D95', line: '#482429' },
      { fill: '#DCB6B5', line: '#482429' },
      { fill: '#AF8285', line: '#482429' },
      { fill: '#D6A9B8', line: '#482429' },
      { fill: '#C59890', line: '#482429' },
    ],
  },
  {
    id: 'east-europe', name: 'Eastern Europe',
    shades: [
      { fill: '#D0CDEC', line: '#302B4B' },
      { fill: '#ADA4CB', line: '#302B4B' },
      { fill: '#DADBFB', line: '#302B4B' },
      { fill: '#9897BD', line: '#302B4B' },
      { fill: '#C5BBDA', line: '#302B4B' },
      { fill: '#8F89AF', line: '#302B4B' },
      { fill: '#ACB5DC', line: '#302B4B' },
      { fill: '#AE9CC0', line: '#302B4B' },
    ],
  },
  {
    id: 'middle-east', name: 'Middle East',
    shades: [
      { fill: '#AEDBDD', line: '#01383B' },
      { fill: '#7DB6BD', line: '#01383B' },
      { fill: '#BBE8E7', line: '#01383B' },
      { fill: '#6EA7A7', line: '#01383B' },
      { fill: '#9FCAD1', line: '#01383B' },
      { fill: '#619A9F', line: '#01383B' },
      { fill: '#8CC4BC', line: '#01383B' },
      { fill: '#79AEBE', line: '#01383B' },
    ],
  },
  {
    id: 'south-asia', name: 'South Asia',
    shades: [
      { fill: '#F4C897', line: '#452901' },
      { fill: '#D1A15C', line: '#452901' },
      { fill: '#FED5B1', line: '#452901' },
      { fill: '#C78E51', line: '#452901' },
      { fill: '#DDBC85', line: '#452901' },
      { fill: '#B78441', line: '#452901' },
      { fill: '#ECA577', line: '#452901' },
      { fill: '#C0A153', line: '#452901' },
    ],
  },
  {
    id: 'steppe', name: 'Central Asia and the Steppe',
    shades: [
      { fill: '#D2D4B6', line: '#323310' },
      { fill: '#A9AF8A', line: '#323310' },
      { fill: '#E2E0C1', line: '#323310' },
      { fill: '#9F9E79', line: '#323310' },
      { fill: '#BDC5A8', line: '#323310' },
      { fill: '#90936E', line: '#323310' },
      { fill: '#C2B792', line: '#323310' },
      { fill: '#9BAB88', line: '#323310' },
    ],
  },
  {
    id: 'east-asia', name: 'East Asia',
    shades: [
      { fill: '#EBC4D9', line: '#482138' },
      { fill: '#CD9AB1', line: '#482138' },
      { fill: '#F7D1EA', line: '#482138' },
      { fill: '#B98BA8', line: '#482138' },
      { fill: '#DEB3C3', line: '#482138' },
      { fill: '#AE7F97', line: '#482138' },
      { fill: '#D0A8CD', line: '#482138' },
      { fill: '#CA93A1', line: '#482138' },
    ],
  },
  {
    id: 'southeast-asia', name: 'Southeast Asia and Oceania',
    shades: [
      { fill: '#ABDECF', line: '#013A2F' },
      { fill: '#76BAAC', line: '#013A2F' },
      { fill: '#BBEBD7', line: '#013A2F' },
      { fill: '#6CAA95', line: '#013A2F' },
      { fill: '#99CDC5', line: '#013A2F' },
      { fill: '#5C9E8E', line: '#013A2F' },
      { fill: '#90C6A7', line: '#013A2F' },
      { fill: '#6CB3B1', line: '#013A2F' },
    ],
  },
]
