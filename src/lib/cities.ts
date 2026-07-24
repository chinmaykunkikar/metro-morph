export type City = {
  slug: string
  name: string
  network: string
  status: 'live' | 'planned'
}

export const CITIES: City[] = [
  { slug: 'mumbai', name: 'Mumbai', network: 'Suburban, Metro & Monorail', status: 'live' },
  { slug: 'bengaluru', name: 'Bengaluru', network: 'Namma Metro', status: 'live' },
]

export const PLANNED: City[] = [
  { slug: 'delhi', name: 'Delhi', network: 'Delhi Metro', status: 'planned' },
  { slug: 'chennai', name: 'Chennai', network: 'Chennai Metro', status: 'planned' },
  { slug: 'kolkata', name: 'Kolkata', network: 'Kolkata Metro', status: 'planned' },
  { slug: 'hyderabad', name: 'Hyderabad', network: 'Hyderabad Metro', status: 'planned' },
  { slug: 'kochi', name: 'Kochi', network: 'Kochi Metro', status: 'planned' },
  { slug: 'pune', name: 'Pune', network: 'Pune Metro', status: 'planned' },
]
