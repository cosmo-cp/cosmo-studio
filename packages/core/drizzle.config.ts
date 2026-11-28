import { defineConfig } from 'drizzle-kit';

export default defineConfig({
    dialect: 'postgresql',
    schema: './database/schema/schema.ts',
    driver: 'pglite',
    dbCredentials: {
        //database folder
        url: '../../cosmodb/',
    },
    out: './migrations',
});
