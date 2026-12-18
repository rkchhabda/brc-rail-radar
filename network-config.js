export const MAIN_SECTIONS = [
  'Surat – Bharuch – Vadodara',
  'Vadodara – Anand – Ahmedabad',
  'Vadodara – Godhra',
]

export const MONITORING_GROUPS = [
  {
    id: 'group-1',
    name: 'Monitoring Group 1',
    description: 'BRC–MYG',
    stations: ['BRC', 'VS', 'VRM', 'PRTN', 'MYG'],
    paths: [['BRC', 'VS'], ['VS', 'VRM'], ['VRM', 'PRTN'], ['PRTN', 'MYG']],
  },
  {
    id: 'group-2',
    name: 'Monitoring Group 2',
    description: 'MYG–BRC–PIO–BJW',
    stations: ['MYG', 'MPR', 'BRC', 'CYI', 'RNO', 'PIO', 'BJW'],
    paths: [['MYG', 'MPR'], ['MPR', 'BRC'], ['BRC', 'CYI'], ['CYI', 'RNO'], ['RNO', 'PIO'], ['PIO', 'BJW']],
  },
  {
    id: 'group-3',
    name: 'Monitoring Group 3',
    description: 'BJW–GER · ANN–CBY · ANND–CBY',
    stations: ['BJW', 'GER', 'ANND', 'CBY'],
    unresolved: ['ANN', 'ANND–CBY relationship verified as Anand–Khambhat only when route data exists'],
    paths: [['BJW', 'GER'], ['ANND', 'CBY']],
  },
  {
    id: 'group-4',
    name: 'Monitoring Group 4',
    description: 'PIO–GDA · ANND–GDA · PRTN–DB–EKNR · DB–CTD–TDRD',
    stations: ['PIO', 'GDA', 'ANND', 'PRTN', 'DB', 'CTD'],
    unresolved: ['ANN', 'EKNR', 'TDRD'],
    paths: [['PIO', 'GDA'], ['ANND', 'GDA'], ['PRTN', 'DB'], ['DB', 'CTD']],
  },
]

export const STATION_ALIASES = {
  ANN: null,
  ANND: 'ANND',
  TDRD: null,
  EKNR: null,
  EKTA: 'DB',
  KHAMBHAT: 'CBY',
  VASAD: 'VDA',
  DABHOI: 'DB',
  PRATAPNAGAR: 'PRTN',
  'CHHOTA UDEPUR': 'CTD',
  'MIYAGAM KARJAN': 'MYG',
  NADIAD: 'ND',
  KATHANA: null,
}

export const SECTION_OPTIONS = [
  { value: '', label: 'All Sections', kind: 'all' },
  { value: '__main_lines', label: 'Main Lines', kind: 'main' },
  { value: '__branch_lines', label: 'Branch Lines', kind: 'branch' },
]

