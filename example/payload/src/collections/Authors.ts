import type { CollectionConfig } from 'payload'

export const Authors: CollectionConfig = {
  slug: 'authors',
  admin: { useAsTitle: 'name', defaultColumns: ['name', 'email'] },
  fields: [
    { name: 'name', type: 'text', required: true, localized: true },
    { name: 'email', type: 'email', required: true, unique: true },
    { name: 'bio', type: 'textarea', localized: true },
  ],
}
