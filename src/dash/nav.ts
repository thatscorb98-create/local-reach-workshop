// The dashboard's routes in one place, so the bar in DashApp and the side rail
// on the desk pages show the same list and a test can read it without CSS.
export interface DashNavItem {
  path: string;
  label: string;
  view: string;
  /** True for the wide desk area: leads, sheet, emails, scoring. */
  desk?: boolean;
}

export const dashNav: DashNavItem[] = [
  { path: '/app/today', label: 'Today', view: 'today' },
  { path: '/app/calls', label: 'Calls', view: 'calls' },
  { path: '/app/replies', label: 'Replies', view: 'replies' },
  { path: '/app/deals', label: 'Money', view: 'deals' },
  { path: '/app/leads', label: 'Leads', view: 'leads', desk: true },
  { path: '/app/sheet', label: 'Sheet', view: 'sheet', desk: true },
  { path: '/app/emails', label: 'Emails', view: 'emails', desk: true },
  { path: '/app/scoring', label: 'Scoring', view: 'scoring', desk: true },
];

export const deskNav: DashNavItem[] = dashNav.filter((item) => item.desk);
