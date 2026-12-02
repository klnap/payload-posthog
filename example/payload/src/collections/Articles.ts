import type { CollectionConfig } from 'payload'

export const Articles: CollectionConfig = {
  slug: 'articles',
  admin: { useAsTitle: 'title', defaultColumns: ['title', 'author', 'stage', 'updatedAt'] },
  versions: { drafts: true },
  fields: [
    { name: 'title', type: 'text', required: true, localized: true },
    { name: 'slug', type: 'text', required: true, unique: true },
    { name: 'summary', type: 'textarea', localized: true },
    { name: 'author', type: 'relationship', relationTo: 'authors', required: true },
    { name: 'stage', type: 'select', defaultValue: 'draft', options: ['draft', 'published'] },
    { name: 'publishedAt', type: 'date' },
    { name: 'content', type: 'richText', localized: true },
  ],
}
