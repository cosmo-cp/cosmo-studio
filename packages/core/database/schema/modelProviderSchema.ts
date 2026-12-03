import { relations } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgEnum, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';

// --- ENUM and Base Fields ---
export enum ModelProviderTypeEnum {
    OPENAI = 'openai',
    ANTHROPIC = 'anthropic',
    GOOGLE = 'google',
    XAI = 'xai',
    GROQ = 'groq',
    MISTRAL = 'mistral',
    DEEPSEEK = 'deepseek',
    OLLAMA = 'ollama',
    MOONSHOT = 'moonshotai',
    PERPLEXITY = 'perplexity',
    BEDROCK = 'amazon-bedrock',
    COHERE = 'cohere',
    LMSTUDIO = 'lmstudio',
    HUGGINGFACE = 'huggingface',
    TOGETHERAI = 'togetherai',
    FIREWORKS = 'fireworks',
    VOYAGE = 'voyage',
    BASETEN = 'baseten',
    CUSTOM = 'custom',
}

// providerTypeEnum removed — provider_type is now stored as plain TEXT.
// This means new providers never require an ALTER TYPE migration.
// The TypeScript enum above still enforces type-safety at the application level.

export const modelProvider = pgTable(
    'ModelProvider',
    {
        // Service-set fields
        id: uuid('id').primaryKey().notNull().defaultRandom(),
        organizationId: uuid('organizationId'),
        userId: uuid('userId'),
        createdAt: timestamp('createdAt').notNull().defaultNow(),
        updatedAt: timestamp('updatedAt'),

        // Discriminator
        type: text('type').$type<ModelProviderTypeEnum>().notNull(),

        // User-editable fields
        name: text('name').notNull(),
        apiKey: text('apiKey').notNull(),

        // Optional for Predefined, required for Custom
        apiUrl: text('apiUrl'),
        config: jsonb('config').$type<Record<string, string>>().notNull().default({}),
    },
    (table) => {
        return {
            organizationIdIdx: index('model_provider_organization_id_idx').on(table.organizationId),
            orgNameUnique: unique('model_provider_org_name_unique')
                .on(table.organizationId, table.name)
                .nullsNotDistinct(),
        };
    },
);

export enum ModelStatusEnum {
    NOT_DEFINED = `not_defined`,
    DEPRECATED = `deprecated`,
}

export const modelStatusEnum = pgEnum('model_status', [ModelStatusEnum.NOT_DEFINED, ModelStatusEnum.DEPRECATED]);

export enum ModelModalityEnum {
    TEXT = 'text',
    IMAGE = 'image',
    AUDIO = 'audio',
    VIDEO = 'video',
    PDF = 'pdf',
}

export const modelModalityEnum = pgEnum('model_modality', [
    ModelModalityEnum.TEXT,
    ModelModalityEnum.IMAGE,
    ModelModalityEnum.AUDIO,
    ModelModalityEnum.VIDEO,
    ModelModalityEnum.PDF,
]);

export const model = pgTable(
    'Model',
    {
        id: uuid('id').primaryKey().notNull().defaultRandom(),
        organizationId: uuid('organizationId'),
        userId: uuid('userId'),
        createdAt: timestamp('createdAt').notNull().defaultNow(),
        updatedAt: timestamp('updatedAt'),
        name: text('name').notNull(),
        modelId: text('modelId').notNull(),
        description: text('description'),
        providerId: uuid('providerId').references(
            () => {
                return modelProvider.id;
            },
            { onDelete: 'cascade' },
        ),
        reasoning: boolean('reasoning').default(false),
        attachment: boolean('attachment').default(false),
        toolCall: boolean('toolCall').default(false),
        status: modelStatusEnum('status').default(ModelStatusEnum.NOT_DEFINED),
        inputModalities: modelModalityEnum('input_modalities').array().notNull().default([]),
        outputModalities: modelModalityEnum('output_modalities').array().notNull().default([]),
        releaseDate: timestamp('releaseDate'),
        lastUpdatedByProvider: timestamp('lastUpdatedByProvider'),
        contextWindow: integer('contextWindow').default(128000),
        maxOutputWindow: integer('maxOutputWindow').default(4096),
    },
    (table) => {
        return {
            organizationIdIdx: index('model_organization_id_idx').on(table.organizationId),
        };
    },
);

export const modelProviderRelations = relations(modelProvider, ({ many }) => {
    return {
        models: many(model),
    };
});

export const modelRelations = relations(model, ({ one }) => {
    return {
        provider: one(modelProvider, {
            fields: [model.providerId],
            references: [modelProvider.id],
        }),
    };
});
