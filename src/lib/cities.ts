export type City = {
  slug: string
  name: string
  network: string
  status: 'live' | 'planned'
}

export const CITIES: City[] = [
  { slug: 'mumbai', name: 'Mumbai', network: 'Suburban & Metro', status: 'live' },
  { slug: 'bengaluru', name: 'Bengaluru', network: 'Namma Metro', status: 'live' },
  { slug: 'delhi', name: 'Delhi', network: 'Delhi Metro', status: 'live' },
  { slug: 'hyderabad', name: 'Hyderabad', network: 'Hyderabad Metro', status: 'live' },
  { slug: 'chennai', name: 'Chennai', network: 'Chennai Metro', status: 'live' },
  { slug: 'kolkata', name: 'Kolkata', network: 'Kolkata Metro', status: 'live' },
  { slug: 'kochi', name: 'Kochi', network: 'Kochi Metro', status: 'live' },
  { slug: 'pune', name: 'Pune', network: 'Pune Metro', status: 'live' },
]

export const PLANNED: City[] = []
