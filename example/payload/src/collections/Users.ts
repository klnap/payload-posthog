import type { CollectionConfig } from 'payload'

export const Users: CollectionConfig = {
  slug: 'users',
  auth: true,
  admin: { useAsTitle: 'email', defaultColumns: ['email', 'name', 'role'] },
  fields: [
    { name: 'name', type: 'text', required: true },
    { name: 'role', type: 'select', defaultValue: 'editor', options: ['admin', 'editor'] },
  ],
}
