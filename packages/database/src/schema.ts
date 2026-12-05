import {
  relations,
  sql,
} from "drizzle-orm";

import {
  bigint,
  char,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

export type DatabaseUserRole =
  | "PLATFORM_ADMIN"
  | "ADMIN"
  | "STORE_MANAGER"
  | "COURIER"
  | "CUSTOMER";

export type DatabaseUserStatus =
  | "ACTIVE"
  | "INACTIVE"
  | "BLOCKED";

export type DatabaseCustomerType =
  | "B2C"
  | "B2B";

export type DatabaseProductStatus =
  | "DRAFT"
  | "ACTIVE"
  | "INACTIVE";

export type DatabaseTryOnCategory =
  | "TOP"
  | "BOTTOM"
  | "DRESS"
  | "OUTERWEAR"
  | "SHOES"
  | "ACCESSORY";

export type DatabaseProductImagePurpose =
  | "GALLERY"
  | "TRY_ON_GARMENT";

export type DatabaseTryOnProvider =
  | "LOCAL"
  | "REPLICATE";

export type DatabaseTryOnJobStatus =
  | "QUEUED"
  | "PROCESSING"
  | "SUCCEEDED"
  | "FAILED"
  | "CANCELLED";

export type DatabaseInventoryMovementType =
  | "ENTRY"
  | "ADJUSTMENT_IN"
  | "ADJUSTMENT_OUT"
  | "RESERVE"
  | "RELEASE"
  | "SALE"
  | "RETURN"
  | "TRANSFER_IN"
  | "TRANSFER_OUT";

export interface DatabaseBrandPalette {
  primary?: string;
  accent: string;
  paper?: string;
  ink?: string;
}

export interface DatabaseCompanyContact {
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  socials?: Record<string, string>;
}

export const companies =
  pgTable(
    "companies",
    {
      id:
        uuid("id")
          .primaryKey(),

      code:
        varchar(
          "code",
          {
            length:
              40,
          },
        )
          .notNull()
          .unique(),

      name:
        varchar(
          "name",
          {
            length:
              160,
          },
        )
          .notNull(),

      description:
        varchar(
          "description",
          {
            length:
              500,
          },
        ),

      ownerUserId:
        uuid(
          "owner_user_id",
        )
          .references(
            (): AnyPgColumn =>
              appUsers.id,
          ),

      slug:
        varchar(
          "slug",
          {
            length:
              60,
          },
        )
          .notNull()
          .unique(),

      displayName:
        varchar(
          "display_name",
          {
            length:
              160,
          },
        ),

      tagline:
        varchar(
          "tagline",
          {
            length:
              200,
          },
        ),

      logoStorageKey:
        varchar(
          "logo_storage_key",
          {
            length:
              120,
          },
        ),

      bannerStorageKey:
        varchar(
          "banner_storage_key",
          {
            length:
              120,
          },
        ),

      brandPalette:
        jsonb(
          "brand_palette",
        )
          .$type<DatabaseBrandPalette>(),

      contact:
        jsonb(
          "contact",
        )
          .$type<DatabaseCompanyContact>(),

      // V34 · directorio público de la plataforma (Fase 4B).
      listed:
        boolean("listed")
          .notNull()
          .default(true),

      segment:
        varchar("segment", { length: 20 })
          .$type<"MUJER" | "HOMBRE" | "DEPORTIVA" | "INFANTIL" | "UNISEX">(),

      active:
        boolean("active")
          .notNull()
          .default(true),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),

      updatedAt:
        timestamp(
          "updated_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),
    },
    (table) => [
      index(
        "idx_companies_active",
      ).on(
        table.active,
      ),
    ],
  );

export const stores =
  pgTable(
    "stores",
    {
      id:
        uuid("id")
          .primaryKey(),

      companyId:
        uuid("company_id")
          .notNull()
          .references(
            () =>
              companies.id,
            {
              onDelete:
                "restrict",
            },
          ),

      code:
        varchar(
          "code",
          {
            length:
              40,
          },
        )
          .notNull(),

      name:
        varchar(
          "name",
          {
            length:
              120,
          },
        )
          .notNull(),

      address:
        varchar(
          "address",
          {
            length:
              240,
          },
        ),

      description:
        varchar(
          "description",
          {
            length:
              500,
          },
        ),

      city:
        varchar(
          "city",
          {
            length:
              120,
          },
        ),

      phone:
        varchar(
          "phone",
          {
            length:
              40,
          },
        ),

      email:
        varchar(
          "email",
          {
            length:
              180,
          },
        ),

      active:
        boolean("active")
          .notNull()
          .default(true),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),

      updatedAt:
        timestamp(
          "updated_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),
    },
    (table) => [
      unique(
        "uq_stores_company_code",
      ).on(
        table.companyId,
        table.code,
      ),

      index(
        "idx_stores_company_id",
      ).on(
        table.companyId,
      ),

      index(
        "idx_stores_city",
      ).on(
        table.city,
      ),

      index(
        "idx_stores_active",
      ).on(
        table.active,
      ),
    ],
  );

export const appUsers =
  pgTable(
    "app_users",
    {
      id:
        uuid("id")
          .primaryKey(),

      firstName:
        varchar(
          "first_name",
          {
            length:
              80,
          },
        )
          .notNull(),

      lastName:
        varchar(
          "last_name",
          {
            length:
              100,
          },
        )
          .notNull(),

      // V31: null solo para clientes sin acceso registrados por una empresa.
      email:
        varchar(
          "email",
          {
            length:
              180,
          },
        )
          .unique(),

      passwordHash:
        varchar(
          "password_hash",
          {
            length:
              120,
          },
        ),

      registeredCompanyId:
        uuid(
          "registered_company_id",
        )
          .references(
            (): AnyPgColumn =>
              companies.id,
          ),

      version:
        integer("version")
          .notNull()
          .default(1),

      role:
        varchar(
          "role",
          {
            length:
              30,
          },
        )
          .$type<
            DatabaseUserRole
          >()
          .notNull(),

      customerType:
        varchar(
          "customer_type",
          {
            length:
              10,
          },
        )
          .$type<
            DatabaseCustomerType
          >(),

      phone:
        varchar(
          "phone",
          {
            length:
              40,
          },
        ),

      businessName:
        varchar(
          "business_name",
          {
            length:
              160,
          },
        ),

      taxId:
        varchar(
          "tax_id",
          {
            length:
              40,
          },
        ),

      status:
        varchar(
          "status",
          {
            length:
              20,
          },
        )
          .$type<
            DatabaseUserStatus
          >()
          .notNull(),

      storeId:
        uuid("store_id")
          .references(
            () =>
              stores.id,
          ),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),

      updatedAt:
        timestamp(
          "updated_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),
    },
    (table) => [
      index(
        "idx_app_users_role",
      ).on(
        table.role,
      ),

      index(
        "idx_app_users_store_id",
      ).on(
        table.storeId,
      ),

      check(
        "ck_app_users_role",
        sql`
          ${table.role}
          in (
            'PLATFORM_ADMIN',
            'ADMIN',
            'STORE_MANAGER',
            'COURIER',
            'CUSTOMER'
          )
        `,
      ),

      check(
        "ck_app_users_status",
        sql`
          ${table.status}
          in (
            'ACTIVE',
            'INACTIVE',
            'BLOCKED'
          )
        `,
      ),

      check(
        "ck_app_users_customer_type",
        sql`
          ${table.customerType}
          is null
          or
          ${table.customerType}
          in (
            'B2C',
            'B2B'
          )
        `,
      ),

      check(
        "ck_store_manager_requires_store",
        sql`
          ${table.role}
          not in ('STORE_MANAGER', 'COURIER')
          or
          ${table.storeId}
          is not null
        `,
      ),

      check(
        "ck_customer_type_by_role",
        sql`
          (
            ${table.role}
            = 'CUSTOMER'
            and
            ${table.customerType}
            is not null
          )
          or
          (
            ${table.role}
            <> 'CUSTOMER'
            and
            ${table.customerType}
            is null
          )
        `,
      ),
    ],
  );

export const categories =
  pgTable(
    "categories",
    {
      id:
        uuid("id")
          .primaryKey(),

      companyId:
        uuid("company_id")
          .notNull()
          .references(
            () =>
              companies.id,
            {
              onDelete:
                "restrict",
            },
          ),

      parentId:
        uuid("parent_id"),

      name:
        varchar(
          "name",
          {
            length:
              120,
          },
        )
          .notNull(),

      slug:
        varchar(
          "slug",
          {
            length:
              140,
          },
        )
          .notNull(),

      description:
        varchar(
          "description",
          {
            length:
              500,
          },
        ),

      active:
        boolean("active")
          .notNull()
          .default(true),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),

      updatedAt:
        timestamp(
          "updated_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),
    },
    (table) => [
      unique(
        "uq_categories_company_id_id",
      ).on(
        table.companyId,
        table.id,
      ),

      unique(
        "uq_categories_company_slug",
      ).on(
        table.companyId,
        table.slug,
      ),

      foreignKey({
        columns: [
          table.companyId,
          table.parentId,
        ],

        foreignColumns: [
          table.companyId,
          table.id,
        ],

        name:
          "fk_categories_company_parent",
      }),

      index(
        "idx_categories_company_id",
      ).on(
        table.companyId,
      ),

      index(
        "idx_categories_parent_id",
      ).on(
        table.parentId,
      ),

      index(
        "idx_categories_active",
      ).on(
        table.active,
      ),

      check(
        "ck_categories_not_self_parent",
        sql`
          ${table.parentId}
          is null
          or
          ${table.parentId}
          <>
          ${table.id}
        `,
      ),
    ],
  );

export const products =
  pgTable(
    "products",
    {
      id:
        uuid("id")
          .primaryKey(),

      companyId:
        uuid("company_id")
          .notNull()
          .references(
            () =>
              companies.id,
            {
              onDelete:
                "restrict",
            },
          ),

      categoryId:
        uuid("category_id")
          .notNull(),

      name:
        varchar(
          "name",
          {
            length:
              180,
          },
        )
          .notNull(),

      slug:
        varchar(
          "slug",
          {
            length:
              200,
          },
        )
          .notNull(),

      description:
        text("description"),

      brand:
        varchar(
          "brand",
          {
            length:
              120,
          },
        )
          .notNull()
          .default("VÉLORA"),

      composition:
        varchar(
          "composition",
          {
            length:
              500,
          },
        ),

      careInstructions:
        varchar(
          "care_instructions",
          {
            length:
              1000,
          },
        ),

      fitNotes:
        varchar(
          "fit_notes",
          {
            length:
              500,
          },
        ),

      status:
        varchar(
          "status",
          {
            length:
              20,
          },
        )
          .$type<
            DatabaseProductStatus
          >()
          .notNull()
          .default("ACTIVE"),

      createdBy:
        uuid("created_by")
          .references(
            () =>
              appUsers.id,
          ),

      updatedBy:
        uuid("updated_by")
          .references(
            () =>
              appUsers.id,
          ),

      tryOnEnabled:
        boolean(
          "try_on_enabled",
        )
          .notNull()
          .default(false),

      tryOnCategory:
        varchar(
          "try_on_category",
          {
            length:
              30,
          },
        )
          .$type<
            DatabaseTryOnCategory
          >(),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),

      updatedAt:
        timestamp(
          "updated_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),

      version:
        integer("version")
          .notNull()
          .default(1),
    },
    (table) => [
      unique(
        "uq_products_company_slug",
      ).on(
        table.companyId,
        table.slug,
      ),

      foreignKey({
        columns: [
          table.companyId,
          table.categoryId,
        ],

        foreignColumns: [
          categories.companyId,
          categories.id,
        ],

        name:
          "fk_products_company_category",
      }),

      index(
        "idx_products_company_id",
      ).on(
        table.companyId,
      ),

      index(
        "idx_products_category_id",
      ).on(
        table.categoryId,
      ),

      index(
        "idx_products_status",
      ).on(
        table.status,
      ),

      index(
        "idx_products_name",
      ).on(
        table.name,
      ),

      check(
        "ck_products_status",
        sql`
          ${table.status}
          in (
            'DRAFT',
            'ACTIVE',
            'INACTIVE'
          )
        `,
      ),

      check(
        "ck_products_try_on_category",
        sql`
          ${table.tryOnCategory}
          is null
          or
          ${table.tryOnCategory}
          in (
            'TOP',
            'BOTTOM',
            'DRESS',
            'OUTERWEAR',
            'SHOES',
            'ACCESSORY'
          )
        `,
      ),

      check(
        "ck_products_try_on_enabled_category",
        sql`
          ${table.tryOnEnabled}
          = false
          or
          ${table.tryOnCategory}
          is not null
        `,
      ),
    ],
  );

export const productVariants =
  pgTable(
    "product_variants",
    {
      id:
        uuid("id")
          .primaryKey(),

      productId:
        uuid("product_id")
          .notNull()
          .references(
            () =>
              products.id,
          ),

      sku:
        varchar(
          "sku",
          {
            length:
              80,
          },
        )
          .notNull()
          .unique(),

      barcode:
        varchar(
          "barcode",
          {
            length:
              100,
          },
        )
          .unique(),

      size:
        varchar(
          "size",
          {
            length:
              30,
          },
        )
          .notNull(),

      color:
        varchar(
          "color",
          {
            length:
              80,
          },
        )
          .notNull(),

      colorHex:
        varchar(
          "color_hex",
          {
            length:
              7,
          },
        ),

      price:
        numeric(
          "price",
          {
            precision:
              12,

            scale:
              2,
          },
        )
          .notNull(),

      compareAtPrice:
        numeric(
          "compare_at_price",
          {
            precision:
              12,

            scale:
              2,
          },
        ),

      currency:
        varchar(
          "currency",
          {
            length:
              3,
          },
        )
          .notNull()
          .default("BOB"),

      active:
        boolean("active")
          .notNull()
          .default(true),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),

      updatedAt:
        timestamp(
          "updated_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),

      version:
        integer("version")
          .notNull()
          .default(1),
    },
    (table) => [
      unique(
        "uq_product_variant_size_color",
      ).on(
        table.productId,
        table.size,
        table.color,
      ),

      index(
        "idx_product_variants_product_id",
      ).on(
        table.productId,
      ),

      index(
        "idx_product_variants_active",
      ).on(
        table.active,
      ),

      check(
        "ck_product_variant_price",
        sql`
          ${table.price}
          >= 0
        `,
      ),

      check(
        "ck_product_variant_compare_price",
        sql`
          ${table.compareAtPrice}
          is null
          or
          ${table.compareAtPrice}
          >=
          ${table.price}
        `,
      ),

      check(
        "ck_product_variant_color_hex",
        sql`
          ${table.colorHex}
          is null
          or
          ${table.colorHex}
          ~
          '^#[0-9A-Fa-f]{6}$'
        `,
      ),
    ],
  );

export const productImages =
  pgTable(
    "product_images",
    {
      id:
        uuid("id")
          .primaryKey(),

      productId:
        uuid("product_id")
          .notNull()
          .references(
            () =>
              products.id,
            {
              onDelete:
                "cascade",
            },
          ),

      variantId:
        uuid("variant_id")
          .references(
            () =>
              productVariants.id,
            {
              onDelete:
                "cascade",
            },
          ),

      imageUrl:
        varchar(
          "image_url",
          {
            length:
              1000,
          },
        )
          .notNull(),

      altText:
        varchar(
          "alt_text",
          {
            length:
              250,
          },
        ),

      sortOrder:
        integer(
          "sort_order",
        )
          .notNull()
          .default(0),

      isPrimary:
        boolean(
          "is_primary",
        )
          .notNull()
          .default(false),

      purpose:
        varchar(
          "purpose",
          {
            length:
              30,
          },
        )
          .$type<
            DatabaseProductImagePurpose
          >()
          .notNull()
          .default("GALLERY"),

      storageKey:
        varchar(
          "storage_key",
          {
            length:
              120,
          },
        ),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),
    },
    (table) => [
      index(
        "idx_product_images_product_id",
      ).on(
        table.productId,
      ),

      index(
        "idx_product_images_variant_id",
      ).on(
        table.variantId,
      ),

      index(
        "idx_product_images_try_on",
      ).on(
        table.productId,
        table.purpose,
        table.variantId,
        table.sortOrder,
      ),

      uniqueIndex(
        "uq_product_images_storage_key",
      )
        .on(
          table.storageKey,
        )
        .where(
          sql`
            ${table.storageKey}
            is not null
          `,
        ),

      check(
        "ck_product_images_sort_order",
        sql`
          ${table.sortOrder}
          >= 0
        `,
      ),

      check(
        "ck_product_images_purpose",
        sql`
          ${table.purpose}
          in (
            'GALLERY',
            'TRY_ON_GARMENT'
          )
        `,
      ),

      check(
        "ck_product_images_storage_key",
        sql`
          ${table.storageKey}
          is null
          or
          ${table.storageKey}
          ~
          '^[0-9a-fA-F-]{36}\.(jpg|png|webp)$'
        `,
      ),
    ],
  );


export const tryOnJobs =
  pgTable(
    "try_on_jobs",
    {
      id:
        uuid("id")
          .primaryKey(),

      userId:
        uuid("user_id")
          .notNull()
          .references(
            () =>
              appUsers.id,
            {
              onDelete:
                "cascade",
            },
          ),

      productId:
        uuid("product_id")
          .notNull()
          .references(
            () =>
              products.id,
          ),

      variantId:
        uuid("variant_id")
          .references(
            () =>
              productVariants.id,
          ),

      garmentImageId:
        uuid("garment_image_id")
          .notNull()
          .references(
            () =>
              productImages.id,
          ),

      provider:
        varchar(
          "provider",
          {
            length:
              20,
          },
        )
          .$type<
            DatabaseTryOnProvider
          >()
          .notNull(),

      externalJobId:
        varchar(
          "external_job_id",
          {
            length:
              255,
          },
        ),

      status:
        varchar(
          "status",
          {
            length:
              20,
          },
        )
          .$type<
            DatabaseTryOnJobStatus
          >()
          .notNull(),

      resultStorageKey:
        varchar(
          "result_storage_key",
          {
            length:
              120,
          },
        ),

      resultContentType:
        varchar(
          "result_content_type",
          {
            length:
              60,
          },
        ),

      resultSizeBytes:
        bigint(
          "result_size_bytes",
          {
            mode:
              "number",
          },
        ),

      errorMessage:
        varchar(
          "error_message",
          {
            length:
              500,
          },
        ),

      durationMs:
        bigint(
          "duration_ms",
          {
            mode:
              "number",
          },
        ),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,
            mode:
              "date",
          },
        )
          .notNull(),

      updatedAt:
        timestamp(
          "updated_at",
          {
            withTimezone:
              true,
            mode:
              "date",
          },
        )
          .notNull(),

      completedAt:
        timestamp(
          "completed_at",
          {
            withTimezone:
              true,
            mode:
              "date",
          },
        ),
    },
    (table) => [
      index(
        "idx_try_on_jobs_user_created",
      ).on(
        table.userId,
        table.createdAt.desc(),
      ),

      index(
        "idx_try_on_jobs_user_status",
      ).on(
        table.userId,
        table.status,
      ),

      uniqueIndex(
        "uq_try_on_jobs_provider_external",
      )
        .on(
          table.provider,
          table.externalJobId,
        )
        .where(
          sql`
            ${table.externalJobId}
            is not null
          `,
        ),

      check(
        "ck_try_on_jobs_provider",
        sql`
          ${table.provider}
          in (
            'LOCAL',
            'REPLICATE'
          )
        `,
      ),

      check(
        "ck_try_on_jobs_status",
        sql`
          ${table.status}
          in (
            'QUEUED',
            'PROCESSING',
            'SUCCEEDED',
            'FAILED',
            'CANCELLED'
          )
        `,
      ),

      check(
        "ck_try_on_jobs_result_size",
        sql`
          ${table.resultSizeBytes}
          is null
          or
          ${table.resultSizeBytes}
          > 0
        `,
      ),

      check(
        "ck_try_on_jobs_duration",
        sql`
          ${table.durationMs}
          is null
          or
          ${table.durationMs}
          >= 0
        `,
      ),

      check(
        "ck_try_on_jobs_result_shape",
        sql`
          (
            ${table.resultStorageKey}
            is null
            and
            ${table.resultContentType}
            is null
            and
            ${table.resultSizeBytes}
            is null
          )
          or
          (
            ${table.resultStorageKey}
            is not null
            and
            ${table.resultContentType}
            is not null
            and
            ${table.resultSizeBytes}
            is not null
          )
        `,
      ),

      check(
        "ck_try_on_jobs_success_has_result",
        sql`
          ${table.status}
          <> 'SUCCEEDED'
          or
          ${table.resultStorageKey}
          is not null
        `,
      ),
    ],
  );

export const warehouses =
  pgTable(
    "warehouses",
    {
      id:
        uuid("id")
          .primaryKey(),

      storeId:
        uuid("store_id")
          .notNull()
          .references(
            () =>
              stores.id,
          ),

      code:
        varchar(
          "code",
          {
            length:
              50,
          },
        )
          .notNull(),

      name:
        varchar(
          "name",
          {
            length:
              120,
          },
        )
          .notNull(),

      description:
        varchar(
          "description",
          {
            length:
              500,
          },
        ),

      active:
        boolean("active")
          .notNull()
          .default(true),

      defaultWarehouse:
        boolean(
          "default_warehouse",
        )
          .notNull()
          .default(false),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),

      updatedAt:
        timestamp(
          "updated_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),
    },
    (table) => [
      unique(
        "uq_warehouses_store_code",
      ).on(
        table.storeId,
        table.code,
      ),

      index(
        "idx_warehouses_store_id",
      ).on(
        table.storeId,
      ),

      index(
        "idx_warehouses_active",
      ).on(
        table.active,
      ),

      uniqueIndex(
        "uq_warehouses_one_default_per_store",
      )
        .on(
          table.storeId,
        )
        .where(
          sql`
            ${table.defaultWarehouse}
          `,
        ),
    ],
  );

export const inventoryStocks =
  pgTable(
    "inventory_stocks",
    {
      id:
        uuid("id")
          .primaryKey(),

      warehouseId:
        uuid("warehouse_id")
          .notNull()
          .references(
            () =>
              warehouses.id,
          ),

      variantId:
        uuid("variant_id")
          .notNull()
          .references(
            () =>
              productVariants.id,
          ),

      physicalQuantity:
        integer(
          "physical_quantity",
        )
          .notNull()
          .default(0),

      committedQuantity:
        integer(
          "committed_quantity",
        )
          .notNull()
          .default(0),

      availableQuantity:
        integer(
          "available_quantity",
        )
          .generatedAlwaysAs(
            sql`
              physical_quantity
              -
              committed_quantity
            `,
          ),

      version:
        bigint(
          "version",
          {
            mode:
              "number",
          },
        )
          .notNull()
          .default(0),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),

      updatedAt:
        timestamp(
          "updated_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),
    },
    (table) => [
      unique(
        "uq_inventory_stock",
      ).on(
        table.warehouseId,
        table.variantId,
      ),

      index(
        "idx_inventory_stocks_warehouse_id",
      ).on(
        table.warehouseId,
      ),

      index(
        "idx_inventory_stocks_variant_id",
      ).on(
        table.variantId,
      ),

      check(
        "ck_inventory_physical_non_negative",
        sql`
          ${table.physicalQuantity}
          >= 0
        `,
      ),

      check(
        "ck_inventory_committed_non_negative",
        sql`
          ${table.committedQuantity}
          >= 0
        `,
      ),

      check(
        "ck_inventory_committed_not_over_physical",
        sql`
          ${table.committedQuantity}
          <=
          ${table.physicalQuantity}
        `,
      ),
    ],
  );

export const inventoryMovements =
  pgTable(
    "inventory_movements",
    {
      id:
        uuid("id")
          .primaryKey(),

      warehouseId:
        uuid("warehouse_id")
          .notNull()
          .references(
            () =>
              warehouses.id,
          ),

      variantId:
        uuid("variant_id")
          .notNull()
          .references(
            () =>
              productVariants.id,
          ),

      movementType:
        varchar(
          "movement_type",
          {
            length:
              30,
          },
        )
          .$type<
            DatabaseInventoryMovementType
          >()
          .notNull(),

      quantity:
        integer("quantity")
          .notNull(),

      physicalDelta:
        integer(
          "physical_delta",
        )
          .notNull()
          .default(0),

      committedDelta:
        integer(
          "committed_delta",
        )
          .notNull()
          .default(0),

      physicalBefore:
        integer(
          "physical_before",
        )
          .notNull(),

      physicalAfter:
        integer(
          "physical_after",
        )
          .notNull(),

      committedBefore:
        integer(
          "committed_before",
        )
          .notNull(),

      committedAfter:
        integer(
          "committed_after",
        )
          .notNull(),

      referenceType:
        varchar(
          "reference_type",
          {
            length:
              40,
          },
        ),

      referenceId:
        uuid(
          "reference_id",
        ),

      reason:
        varchar(
          "reason",
          {
            length:
              500,
          },
        ),

      performedBy:
        uuid(
          "performed_by",
        )
          .references(
            () =>
              appUsers.id,
          ),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),
    },
    (table) => [
      index(
        "idx_inventory_movements_warehouse_id",
      ).on(
        table.warehouseId,
      ),

      index(
        "idx_inventory_movements_variant_id",
      ).on(
        table.variantId,
      ),

      index(
        "idx_inventory_movements_created_at",
      ).on(
        table.createdAt,
      ),

      index(
        "idx_inventory_movements_reference",
      ).on(
        table.referenceType,
        table.referenceId,
      ),

      check(
        "ck_inventory_movement_type",
        sql`
          ${table.movementType}
          in (
            'ENTRY',
            'ADJUSTMENT_IN',
            'ADJUSTMENT_OUT',
            'RESERVE',
            'RELEASE',
            'SALE',
            'RETURN',
            'TRANSFER_IN',
            'TRANSFER_OUT'
          )
        `,
      ),

      check(
        "ck_inventory_movement_quantity",
        sql`
          ${table.quantity}
          > 0
        `,
      ),

      check(
        "ck_inventory_movement_has_delta",
        sql`
          ${table.physicalDelta}
          <> 0
          or
          ${table.committedDelta}
          <> 0
        `,
      ),

      check(
        "ck_inventory_physical_result",
        sql`
          ${table.physicalAfter}
          =
          ${table.physicalBefore}
          +
          ${table.physicalDelta}
        `,
      ),

      check(
        "ck_inventory_committed_result",
        sql`
          ${table.committedAfter}
          =
          ${table.committedBefore}
          +
          ${table.committedDelta}
        `,
      ),

      check(
        "ck_inventory_movement_before",
        sql`
          ${table.physicalBefore}
          >= 0
          and
          ${table.committedBefore}
          >= 0
          and
          ${table.committedBefore}
          <=
          ${table.physicalBefore}
        `,
      ),

      check(
        "ck_inventory_movement_after",
        sql`
          ${table.physicalAfter}
          >= 0
          and
          ${table.committedAfter}
          >= 0
          and
          ${table.committedAfter}
          <=
          ${table.physicalAfter}
        `,
      ),
    ],
  );


export type DatabaseAuditHttpMethod =
  | "POST"
  | "PUT"
  | "PATCH"
  | "DELETE";

export const auditEvents =
  pgTable(
    "audit_events",
    {
      id:
        uuid("id")
          .primaryKey(),

      occurredAt:
        timestamp(
          "occurred_at",
          {
            withTimezone:
              true,
            mode:
              "date",
          },
        )
          .notNull()
          .defaultNow(),

      actorUserId:
        uuid("actor_user_id"),

      actorEmail:
        varchar(
          "actor_email",
          {
            length:
              254,
          },
        ),

      actorName:
        varchar(
          "actor_name",
          {
            length:
              200,
          },
        ),

      actorRole:
        varchar(
          "actor_role",
          {
            length:
              32,
          },
        )
          .notNull(),

      category:
        varchar(
          "category",
          {
            length:
              48,
          },
        )
          .notNull(),

      httpMethod:
        varchar(
          "http_method",
          {
            length:
              8,
          },
        )
          .$type<
            DatabaseAuditHttpMethod
          >()
          .notNull(),

      routePattern:
        varchar(
          "route_pattern",
          {
            length:
              512,
          },
        )
          .notNull(),

      requestPath:
        varchar(
          "request_path",
          {
            length:
              512,
          },
        )
          .notNull(),

      statusCode:
        integer(
          "status_code",
        )
          .notNull(),

      success:
        boolean(
          "success",
        )
          .notNull(),

      requestId:
        varchar(
          "request_id",
          {
            length:
              128,
          },
        ),
    },
    (table) => [
      index(
        "idx_audit_events_occurred_at",
      ).on(
        table.occurredAt,
      ),

      index(
        "idx_audit_events_actor",
      ).on(
        table.actorUserId,
        table.occurredAt,
      ),

      index(
        "idx_audit_events_category",
      ).on(
        table.category,
        table.occurredAt,
      ),

      index(
        "idx_audit_events_route",
      ).on(
        table.routePattern,
        table.occurredAt,
      ),

      check(
        "ck_audit_events_http_method",
        sql`
          ${table.httpMethod}
          in (
            'POST',
            'PUT',
            'PATCH',
            'DELETE'
          )
        `,
      ),

      check(
        "ck_audit_events_status_code",
        sql`
          ${table.statusCode}
          >= 100
          and
          ${table.statusCode}
          <= 599
        `,
      ),
    ],
  );

export const companiesRelations =
  relations(
    companies,
    ({ many }) => ({
      stores:
        many(
          stores,
        ),

      categories:
        many(
          categories,
        ),

      products:
        many(
          products,
        ),
    }),
  );

export const storesRelations =
  relations(
    stores,
    ({ one, many }) => ({
      company:
        one(
          companies,
          {
            fields: [
              stores.companyId,
            ],

            references: [
              companies.id,
            ],
          },
        ),

      users:
        many(
          appUsers,
        ),

      warehouses:
        many(
          warehouses,
        ),
    }),
  );

export const appUsersRelations =
  relations(
    appUsers,
    ({ one, many }) => ({
      store:
        one(
          stores,
          {
            fields: [
              appUsers.storeId,
            ],

            references: [
              stores.id,
            ],
          },
        ),

      productsCreated:
        many(
          products,
          {
            relationName:
              "productsCreatedBy",
          },
        ),

      productsUpdated:
        many(
          products,
          {
            relationName:
              "productsUpdatedBy",
          },
        ),

      inventoryMovements:
        many(
          inventoryMovements,
          {
            relationName:
              "inventoryMovementsPerformedBy",
          },
        ),
    }),
  );

export const categoriesRelations =
  relations(
    categories,
    ({ one, many }) => ({
      company:
        one(
          companies,
          {
            fields: [
              categories.companyId,
            ],

            references: [
              companies.id,
            ],
          },
        ),

      parent:
        one(
          categories,
          {
            fields: [
              categories.companyId,
              categories.parentId,
            ],

            references: [
              categories.companyId,
              categories.id,
            ],

            relationName:
              "categoryHierarchy",
          },
        ),

      children:
        many(
          categories,
          {
            relationName:
              "categoryHierarchy",
          },
        ),

      products:
        many(
          products,
        ),
    }),
  );

export const productsRelations =
  relations(
    products,
    ({ one, many }) => ({
      company:
        one(
          companies,
          {
            fields: [
              products.companyId,
            ],

            references: [
              companies.id,
            ],
          },
        ),

      category:
        one(
          categories,
          {
            fields: [
              products.companyId,
              products.categoryId,
            ],

            references: [
              categories.companyId,
              categories.id,
            ],
          },
        ),

      creator:
        one(
          appUsers,
          {
            fields: [
              products.createdBy,
            ],

            references: [
              appUsers.id,
            ],

            relationName:
              "productsCreatedBy",
          },
        ),

      updater:
        one(
          appUsers,
          {
            fields: [
              products.updatedBy,
            ],

            references: [
              appUsers.id,
            ],

            relationName:
              "productsUpdatedBy",
          },
        ),

      variants:
        many(
          productVariants,
        ),

      images:
        many(
          productImages,
        ),
    }),
  );

export const productVariantsRelations =
  relations(
    productVariants,
    ({ one, many }) => ({
      product:
        one(
          products,
          {
            fields: [
              productVariants.productId,
            ],

            references: [
              products.id,
            ],
          },
        ),

      images:
        many(
          productImages,
        ),

      stocks:
        many(
          inventoryStocks,
        ),

      movements:
        many(
          inventoryMovements,
        ),
    }),
  );

export const productImagesRelations =
  relations(
    productImages,
    ({ one }) => ({
      product:
        one(
          products,
          {
            fields: [
              productImages.productId,
            ],

            references: [
              products.id,
            ],
          },
        ),

      variant:
        one(
          productVariants,
          {
            fields: [
              productImages.variantId,
            ],

            references: [
              productVariants.id,
            ],
          },
        ),
    }),
  );

export const warehousesRelations =
  relations(
    warehouses,
    ({ one, many }) => ({
      store:
        one(
          stores,
          {
            fields: [
              warehouses.storeId,
            ],

            references: [
              stores.id,
            ],
          },
        ),

      stocks:
        many(
          inventoryStocks,
        ),

      movements:
        many(
          inventoryMovements,
        ),
    }),
  );

export const inventoryStocksRelations =
  relations(
    inventoryStocks,
    ({ one }) => ({
      warehouse:
        one(
          warehouses,
          {
            fields: [
              inventoryStocks.warehouseId,
            ],

            references: [
              warehouses.id,
            ],
          },
        ),

      variant:
        one(
          productVariants,
          {
            fields: [
              inventoryStocks.variantId,
            ],

            references: [
              productVariants.id,
            ],
          },
        ),
    }),
  );

export const inventoryMovementsRelations =
  relations(
    inventoryMovements,
    ({ one }) => ({
      warehouse:
        one(
          warehouses,
          {
            fields: [
              inventoryMovements.warehouseId,
            ],

            references: [
              warehouses.id,
            ],
          },
        ),

      variant:
        one(
          productVariants,
          {
            fields: [
              inventoryMovements.variantId,
            ],

            references: [
              productVariants.id,
            ],
          },
        ),

      performer:
        one(
          appUsers,
          {
            fields: [
              inventoryMovements.performedBy,
            ],

            references: [
              appUsers.id,
            ],

            relationName:
              "inventoryMovementsPerformedBy",
          },
        ),
    }),
  );

export type CompanyRow =
  typeof companies.$inferSelect;

export type StoreRow =
  typeof stores.$inferSelect;

export type AppUserRow =
  typeof appUsers.$inferSelect;

export type CategoryRow =
  typeof categories.$inferSelect;

export type ProductRow =
  typeof products.$inferSelect;

export type ProductVariantRow =
  typeof productVariants.$inferSelect;

export type ProductImageRow =
  typeof productImages.$inferSelect;

export type WarehouseRow =
  typeof warehouses.$inferSelect;

export type InventoryStockRow =
  typeof inventoryStocks.$inferSelect;

export type InventoryMovementRow =
  typeof inventoryMovements.$inferSelect;
export type DatabaseCashSessionStatus =
  | "OPEN"
  | "CLOSED";

export type DatabaseCashMovementType =
  | "CASH_IN"
  | "CASH_OUT";

export const pointsOfSale =
  pgTable(
    "points_of_sale",
    {
      id:
        uuid("id")
          .primaryKey(),

      storeId:
        uuid("store_id")
          .notNull()
          .references(
            () => stores.id,
          ),

      warehouseId:
        uuid("warehouse_id")
          .notNull()
          .references(
            () => warehouses.id,
          ),

      code:
        varchar(
          "code",
          {
            length: 40,
          },
        )
          .notNull(),

      name:
        varchar(
          "name",
          {
            length: 120,
          },
        )
          .notNull(),

      active:
        boolean("active")
          .notNull()
          .default(true),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone: true,
            mode: "date",
          },
        )
          .notNull(),

      updatedAt:
        timestamp(
          "updated_at",
          {
            withTimezone: true,
            mode: "date",
          },
        )
          .notNull(),
    },
    (table) => [
      unique(
        "uq_points_of_sale_store_code",
      ).on(
        table.storeId,
        table.code,
      ),

      unique(
        "uq_points_of_sale_id_warehouse",
      ).on(
        table.id,
        table.warehouseId,
      ),

      index(
        "idx_points_of_sale_store",
      ).on(
        table.storeId,
      ),

      index(
        "idx_points_of_sale_warehouse",
      ).on(
        table.warehouseId,
      ),

      index(
        "idx_points_of_sale_active",
      ).on(
        table.active,
      ),
    ],
  );

export const cashSessions =
  pgTable(
    "cash_sessions",
    {
      id:
        uuid("id")
          .primaryKey(),

      sessionNumber:
        varchar(
          "session_number",
          {
            length: 50,
          },
        )
          .notNull()
          .unique(),

      pointOfSaleId:
        uuid("point_of_sale_id")
          .notNull()
          .references(
            () => pointsOfSale.id,
          ),

      openedBy:
        uuid("opened_by")
          .notNull()
          .references(
            () => appUsers.id,
          ),

      closedBy:
        uuid("closed_by")
          .references(
            () => appUsers.id,
          ),

      status:
        varchar(
          "status",
          {
            length: 20,
          },
        )
          .$type<DatabaseCashSessionStatus>()
          .notNull(),

      currency:
        varchar(
          "currency",
          {
            length: 3,
          },
        )
          .notNull(),

      openingAmount:
        numeric(
          "opening_amount",
          {
            precision: 12,
            scale: 2,
          },
        )
          .notNull(),

      expectedCashAmount:
        numeric(
          "expected_cash_amount",
          {
            precision: 12,
            scale: 2,
          },
        ),

      countedCashAmount:
        numeric(
          "counted_cash_amount",
          {
            precision: 12,
            scale: 2,
          },
        ),

      cashDifference:
        numeric(
          "cash_difference",
          {
            precision: 12,
            scale: 2,
          },
        ),

      openingNotes:
        varchar(
          "opening_notes",
          {
            length: 500,
          },
        ),

      closingNotes:
        varchar(
          "closing_notes",
          {
            length: 500,
          },
        ),

      openedAt:
        timestamp(
          "opened_at",
          {
            withTimezone: true,
            mode: "date",
          },
        )
          .notNull(),

      closedAt:
        timestamp(
          "closed_at",
          {
            withTimezone: true,
            mode: "date",
          },
        ),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone: true,
            mode: "date",
          },
        )
          .notNull(),

      updatedAt:
        timestamp(
          "updated_at",
          {
            withTimezone: true,
            mode: "date",
          },
        )
          .notNull(),

      version:
        bigint(
          "version",
          {
            mode: "number",
          },
        )
          .notNull()
          .default(0),
    },
    (table) => [
      unique(
        "uq_cash_sessions_id_pos",
      ).on(
        table.id,
        table.pointOfSaleId,
      ),

      uniqueIndex(
        "uq_cash_sessions_open_pos",
      )
        .on(
          table.pointOfSaleId,
        )
        .where(
          sql`
            ${table.status}
            = 'OPEN'
          `,
        ),

      index(
        "idx_cash_sessions_pos",
      ).on(
        table.pointOfSaleId,
        table.openedAt,
      ),

      index(
        "idx_cash_sessions_opened_by",
      ).on(
        table.openedBy,
        table.openedAt,
      ),

      index(
        "idx_cash_sessions_status",
      ).on(
        table.status,
      ),

      check(
        "ck_cash_sessions_status",
        sql`
          ${table.status}
          in ('OPEN', 'CLOSED')
        `,
      ),

      check(
        "ck_cash_sessions_opening_amount",
        sql`${table.openingAmount} >= 0`,
      ),

      check(
        "ck_cash_sessions_expected_amount",
        sql`
          ${table.expectedCashAmount}
          is null
          or ${table.expectedCashAmount} >= 0
        `,
      ),

      check(
        "ck_cash_sessions_counted_amount",
        sql`
          ${table.countedCashAmount}
          is null
          or ${table.countedCashAmount} >= 0
        `,
      ),

      check(
        "ck_cash_sessions_state",
        sql`
          (
            ${table.status} = 'OPEN'
            and ${table.closedBy} is null
            and ${table.closedAt} is null
            and ${table.expectedCashAmount} is null
            and ${table.countedCashAmount} is null
            and ${table.cashDifference} is null
          )
          or
          (
            ${table.status} = 'CLOSED'
            and ${table.closedBy} is not null
            and ${table.closedAt} is not null
            and ${table.expectedCashAmount} is not null
            and ${table.countedCashAmount} is not null
            and ${table.cashDifference} is not null
          )
        `,
      ),
    ],
  );

export const cashMovements =
  pgTable(
    "cash_movements",
    {
      id:
        uuid("id")
          .primaryKey(),

      cashSessionId:
        uuid("cash_session_id")
          .notNull()
          .references(
            () => cashSessions.id,
          ),

      movementType:
        varchar(
          "movement_type",
          {
            length: 20,
          },
        )
          .$type<DatabaseCashMovementType>()
          .notNull(),

      amount:
        numeric(
          "amount",
          {
            precision: 12,
            scale: 2,
          },
        )
          .notNull(),

      reason:
        varchar(
          "reason",
          {
            length: 500,
          },
        )
          .notNull(),

      createdBy:
        uuid("created_by")
          .notNull()
          .references(
            () => appUsers.id,
          ),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone: true,
            mode: "date",
          },
        )
          .notNull(),
    },
    (table) => [
      index(
        "idx_cash_movements_session",
      ).on(
        table.cashSessionId,
        table.createdAt,
      ),

      index(
        "idx_cash_movements_type",
      ).on(
        table.movementType,
      ),

      check(
        "ck_cash_movements_type",
        sql`
          ${table.movementType}
          in ('CASH_IN', 'CASH_OUT')
        `,
      ),

      check(
        "ck_cash_movements_amount",
        sql`${table.amount} > 0`,
      ),
    ],
  );

export type PointOfSaleRow =
  typeof pointsOfSale.$inferSelect;

export type CashSessionRow =
  typeof cashSessions.$inferSelect;

export type CashMovementRow =
  typeof cashMovements.$inferSelect;

export const shoppingCarts =
  pgTable(
    "shopping_carts",
    {
      id:
        uuid("id")
          .primaryKey(),

      userId:
        uuid("user_id")
          .notNull()
          .references(
            () =>
              appUsers.id,
          ),

      companyId:
        uuid("company_id")
          .references(
            () =>
              companies.id,
          ),

      storeId:
        uuid("store_id")
          .references(
            () =>
              stores.id,
          ),

      status:
        varchar(
          "status",
          {
            length:
              20,
          },
        )
          .$type<
            | "ACTIVE"
            | "CONVERTED"
            | "ABANDONED"
          >()
          .notNull(),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),

      updatedAt:
        timestamp(
          "updated_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),
    },
    (table) => [
      index(
        "idx_shopping_carts_user",
      ).on(
        table.userId,
      ),

      check(
        "ck_shopping_carts_status",
        sql`
          ${table.status}
          in (
            'ACTIVE',
            'CONVERTED',
            'ABANDONED'
          )
        `,
      ),

      uniqueIndex(
        "uq_shopping_carts_active_user_company",
      )
        .on(
          table.userId,
          table.companyId,
        )
        .where(
          sql`
            ${table.status}
            =
            'ACTIVE'
            and
            ${table.companyId}
            is not null
          `,
        ),

      uniqueIndex(
        "uq_shopping_carts_active_user_unscoped",
      )
        .on(
          table.userId,
        )
        .where(
          sql`
            ${table.status}
            =
            'ACTIVE'
            and
            ${table.companyId}
            is null
          `,
        ),
    ],
  );

export const shoppingCartItems =
  pgTable(
    "shopping_cart_items",
    {
      id:
        uuid("id")
          .primaryKey(),

      cartId:
        uuid("cart_id")
          .notNull()
          .references(
            () =>
              shoppingCarts.id,
            {
              onDelete:
                "cascade",
            },
          ),

      variantId:
        uuid("variant_id")
          .notNull()
          .references(
            () =>
              productVariants.id,
          ),

      quantity:
        integer(
          "quantity",
        )
          .notNull(),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),

      updatedAt:
        timestamp(
          "updated_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),
    },
    (table) => [
      unique(
        "uq_shopping_cart_item_variant",
      ).on(
        table.cartId,
        table.variantId,
      ),

      index(
        "idx_shopping_cart_items_cart",
      ).on(
        table.cartId,
      ),

      index(
        "idx_shopping_cart_items_variant",
      ).on(
        table.variantId,
      ),

      check(
        "ck_shopping_cart_items_quantity",
        sql`
          ${table.quantity}
          >
          0
        `,
      ),
    ],
  );
export type DatabaseOrderChannel =
  | "ECOMMERCE"
  | "POS";

export type DatabaseFulfillmentType =
  | "DELIVERY"
  | "PICKUP"
  | "IN_STORE";

export type DatabaseOrderStatus =
  | "RESERVED"
  | "CANCELLED"
  | "FULFILLED";

export const customerAddresses =
  pgTable(
    "customer_addresses",
    {
      id:
        uuid("id")
          .primaryKey(),

      userId:
        uuid("user_id")
          .notNull()
          .references(
            () =>
              appUsers.id,
          ),

      label:
        varchar(
          "label",
          {
            length:
              60,
          },
        )
          .notNull(),

      recipientName:
        varchar(
          "recipient_name",
          {
            length:
              180,
          },
        )
          .notNull(),

      recipientPhone:
        varchar(
          "recipient_phone",
          {
            length:
              40,
          },
        )
          .notNull(),

      department:
        varchar(
          "department",
          {
            length:
              100,
          },
        )
          .notNull(),

      city:
        varchar(
          "city",
          {
            length:
              100,
          },
        )
          .notNull(),

      zone:
        varchar(
          "zone",
          {
            length:
              120,
          },
        ),

      addressLine:
        varchar(
          "address_line",
          {
            length:
              240,
          },
        )
          .notNull(),

      reference:
        varchar(
          "reference",
          {
            length:
              300,
          },
        ),

      isDefault:
        boolean(
          "is_default",
        )
          .notNull()
          .default(false),

      active:
        boolean("active")
          .notNull()
          .default(true),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),

      updatedAt:
        timestamp(
          "updated_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),
    },
    (table) => [
      index(
        "idx_customer_addresses_user_id",
      ).on(
        table.userId,
      ),

      index(
        "idx_customer_addresses_user_active",
      ).on(
        table.userId,
        table.active,
      ),

      uniqueIndex(
        "uq_customer_default_active_address",
      )
        .on(
          table.userId,
        )
        .where(
          sql`
            ${table.isDefault}
            =
            true
            and
            ${table.active}
            =
            true
          `,
        ),
    ],
  );

export const orders =
  pgTable(
    "orders",
    {
      id:
        uuid("id")
          .primaryKey(),

      orderNumber:
        varchar(
          "order_number",
          {
            length:
              40,
          },
        )
          .notNull()
          .unique(),

      customerId:
        uuid(
          "customer_id",
        )
          .references(
            () =>
              appUsers.id,
          ),

      sourceCartId:
        uuid(
          "source_cart_id",
        )
          .references(
            () =>
              shoppingCarts.id,
          )
          .unique(),

      warehouseId:
        uuid(
          "warehouse_id",
        )
          .notNull()
          .references(
            () =>
              warehouses.id,
          ),

      addressId:
        uuid(
          "address_id",
        )
          .references(
            () =>
              customerAddresses.id,
          ),

      orderChannel:
        varchar(
          "order_channel",
          {
            length:
              20,
          },
        )
          .$type<
            DatabaseOrderChannel
          >()
          .notNull(),

      pointOfSaleId:
        uuid(
          "point_of_sale_id",
        ),

      cashSessionId:
        uuid(
          "cash_session_id",
        ),

      fulfillmentType:
        varchar(
          "fulfillment_type",
          {
            length:
              20,
          },
        )
          .$type<
            DatabaseFulfillmentType
          >()
          .notNull(),

      status:
        varchar(
          "status",
          {
            length:
              20,
          },
        )
          .$type<
            DatabaseOrderStatus
          >()
          .notNull(),

      currency:
        varchar(
          "currency",
          {
            length:
              3,
          },
        )
          .notNull(),

      subtotal:
        numeric(
          "subtotal",
          {
            precision:
              12,

            scale:
              2,
          },
        )
          .notNull(),

      total:
        numeric(
          "total",
          {
            precision:
              12,

            scale:
              2,
          },
        )
          .notNull(),

      discountAmount:
        numeric(
          "discount_amount",
          {
            precision:
              12,

            scale:
              2,
          },
        )
          .notNull()
          .default("0"),

      discountReason:
        varchar(
          "discount_reason",
          {
            length:
              120,
          },
        ),

      /** V38 (módulo C): lo aplicado por el punto único de cálculo, para auditoría. */
      couponId: uuid("coupon_id"),
      couponCode: varchar("coupon_code", { length: 32 }),
      couponDiscount: numeric("coupon_discount", { precision: 12, scale: 2 }).notNull().default("0"),
      pointsRedeemed: integer("points_redeemed").notNull().default(0),
      pointsDiscount: numeric("points_discount", { precision: 12, scale: 2 }).notNull().default("0"),

      recipientName:
        varchar(
          "recipient_name",
          {
            length:
              180,
          },
        ),

      recipientPhone:
        varchar(
          "recipient_phone",
          {
            length:
              40,
          },
        ),

      department:
        varchar(
          "department",
          {
            length:
              100,
          },
        ),

      city:
        varchar(
          "city",
          {
            length:
              100,
          },
        ),

      zone:
        varchar(
          "zone",
          {
            length:
              120,
          },
        ),

      addressLine:
        varchar(
          "address_line",
          {
            length:
              240,
          },
        ),

      addressReference:
        varchar(
          "address_reference",
          {
            length:
              300,
          },
        ),

      notes:
        varchar(
          "notes",
          {
            length:
              500,
          },
        ),

      idempotencyKeyHash:
        varchar(
          "idempotency_key_hash",
          {
            length:
              64,
          },
        ),

      clientOperationId:
        uuid(
          "client_operation_id",
        ),

      clientCreatedAt:
        timestamp(
          "client_created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        ),

      syncedAt:
        timestamp(
          "synced_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        ),

      cancelledAt:
        timestamp(
          "cancelled_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        ),

      fulfilledAt:
        timestamp(
          "fulfilled_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        ),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),

      updatedAt:
        timestamp(
          "updated_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),
    },
    (table) => [
      index(
        "idx_orders_customer",
      ).on(
        table.customerId,
        table.createdAt,
      ),

      index(
        "idx_orders_warehouse",
      ).on(
        table.warehouseId,
        table.createdAt,
      ),

      index(
        "idx_orders_status",
      ).on(
        table.status,
      ),

      index(
        "idx_orders_channel",
      ).on(
        table.orderChannel,
      ),

      index(
        "idx_orders_point_of_sale",
      ).on(
        table.pointOfSaleId,
        table.createdAt,
      ),

      index(
        "idx_orders_cash_session",
      ).on(
        table.cashSessionId,
        table.createdAt,
      ),

      uniqueIndex(
        "uq_orders_client_operation",
      )
        .on(
          table.clientOperationId,
        )
        .where(
          sql`
            ${table.clientOperationId}
            is not null
          `,
        ),

      index(
        "idx_orders_ecommerce_offline_sync",
      )
        .on(
          table.customerId,
          table.syncedAt,
        )
        .where(
          sql`
            ${table.orderChannel}
            =
            'ECOMMERCE'
            and
            ${table.clientOperationId}
            is not null
          `,
        ),

      foreignKey({
        columns: [
          table.pointOfSaleId,
          table.warehouseId,
        ],
        foreignColumns: [
          pointsOfSale.id,
          pointsOfSale.warehouseId,
        ],
        name:
          "fk_orders_pos_warehouse",
      }),

      foreignKey({
        columns: [
          table.cashSessionId,
          table.pointOfSaleId,
        ],
        foreignColumns: [
          cashSessions.id,
          cashSessions.pointOfSaleId,
        ],
        name:
          "fk_orders_cash_session_pos",
      }),

      check(
        "ck_orders_channel",
        sql`
          ${table.orderChannel}
          in (
            'ECOMMERCE',
            'POS'
          )
        `,
      ),

      check(
        "ck_orders_fulfillment_type",
        sql`
          ${table.fulfillmentType}
          in (
            'DELIVERY',
            'PICKUP',
            'IN_STORE'
          )
        `,
      ),

      check(
        "ck_orders_status",
        sql`
          ${table.status}
          in (
            'RESERVED',
            'CANCELLED',
            'FULFILLED'
          )
        `,
      ),

      check(
        "ck_orders_totals",
        sql`
          ${table.subtotal}
          >= 0
          and
          ${table.total}
          >= 0
        `,
      ),

      check(
        "ck_orders_channel_shape",
        sql`
          (
            ${table.orderChannel}
            =
            'ECOMMERCE'
            and
            ${table.customerId}
            is not null
            and
            ${table.pointOfSaleId}
            is null
            and
            ${table.cashSessionId}
            is null
            and
            (
              (
                ${table.sourceCartId}
                is not null
                and
                ${table.clientOperationId}
                is null
                and
                ${table.clientCreatedAt}
                is null
                and
                ${table.syncedAt}
                is null
              )
              or
              (
                ${table.sourceCartId}
                is null
                and
                ${table.clientOperationId}
                is not null
                and
                ${table.clientCreatedAt}
                is not null
                and
                ${table.syncedAt}
                is not null
              )
            )
          )
          or
          (
            ${table.orderChannel}
            =
            'POS'
            and
            ${table.sourceCartId}
            is null
            and
            ${table.pointOfSaleId}
            is not null
            and
            ${table.cashSessionId}
            is not null
            and
            ${table.fulfillmentType}
            =
            'IN_STORE'
          )
        `,
      ),

      check(
        "ck_orders_fulfillment_address",
        sql`
          (
            ${table.orderChannel}
            =
            'ECOMMERCE'
            and
            ${table.fulfillmentType}
            =
            'DELIVERY'
            and
            ${table.addressId}
            is not null
            and
            ${table.recipientName}
            is not null
            and
            ${table.recipientPhone}
            is not null
            and
            ${table.department}
            is not null
            and
            ${table.city}
            is not null
            and
            ${table.addressLine}
            is not null
          )
          or
          (
            ${table.orderChannel}
            =
            'ECOMMERCE'
            and
            ${table.fulfillmentType}
            =
            'PICKUP'
            and
            ${table.addressId}
            is null
          )
          or
          (
            ${table.orderChannel}
            =
            'POS'
            and
            ${table.fulfillmentType}
            =
            'IN_STORE'
            and
            ${table.addressId}
            is null
          )
        `,
      ),
    ],
  );

export const orderItems =
  pgTable(
    "order_items",
    {
      id:
        uuid("id")
          .primaryKey(),

      orderId:
        uuid(
          "order_id",
        )
          .notNull()
          .references(
            () =>
              orders.id,
            {
              onDelete:
                "cascade",
            },
          ),

      variantId:
        uuid(
          "variant_id",
        )
          .notNull()
          .references(
            () =>
              productVariants.id,
          ),

      productName:
        varchar(
          "product_name",
          {
            length:
              180,
          },
        )
          .notNull(),

      sku:
        varchar(
          "sku",
          {
            length:
              80,
          },
        )
          .notNull(),

      size:
        varchar(
          "size",
          {
            length:
              30,
          },
        )
          .notNull(),

      color:
        varchar(
          "color",
          {
            length:
              80,
          },
        )
          .notNull(),

      unitPrice:
        numeric(
          "unit_price",
          {
            precision:
              12,

            scale:
              2,
          },
        )
          .notNull(),

      currency:
        varchar(
          "currency",
          {
            length:
              3,
          },
        )
          .notNull(),

      quantity:
        integer(
          "quantity",
        )
          .notNull(),

      subtotal:
        numeric(
          "subtotal",
          {
            precision:
              12,

            scale:
              2,
          },
        )
          .notNull(),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),
    },
    (table) => [
      unique(
        "uq_order_item_variant",
      ).on(
        table.orderId,
        table.variantId,
      ),

      index(
        "idx_order_items_order",
      ).on(
        table.orderId,
      ),

      index(
        "idx_order_items_variant",
      ).on(
        table.variantId,
      ),

      check(
        "ck_order_items_quantity",
        sql`
          ${table.quantity}
          >
          0
        `,
      ),

      check(
        "ck_order_items_amounts",
        sql`
          ${table.unitPrice}
          >=
          0
          and
          ${table.subtotal}
          >=
          0
        `,
      ),
    ],
  );


export type DatabasePaymentMethod =
  | "COD"
  | "CASH"
  | "CARD"
  | "WEB"
  | "QR"
  | "TRANSFER";

export type DatabasePaymentStatus =
  | "PENDING"
  | "PENDING_REVIEW"
  | "PAID"
  | "FAILED"
  | "CANCELLED"
  | "EXPIRED"
  | "REFUNDED";

export const orderInventoryAllocations =
  pgTable(
    "order_inventory_allocations",
    {
      orderId:
        uuid("order_id")
          .notNull()
          .references(
            () =>
              orders.id,
            {
              onDelete:
                "cascade",
            },
          ),

      orderItemId:
        uuid("order_item_id")
          .notNull()
          .references(
            () =>
              orderItems.id,
            {
              onDelete:
                "cascade",
            },
          ),

      warehouseId:
        uuid("warehouse_id")
          .notNull()
          .references(
            () =>
              warehouses.id,
          ),

      quantity:
        integer("quantity")
          .notNull(),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull()
          .defaultNow(),
    },
    (table) => [
      primaryKey({
        columns: [
          table.orderItemId,
          table.warehouseId,
        ],
        name:
          "pk_order_inventory_allocations",
      }),

      index(
        "idx_order_inventory_allocations_order",
      ).on(
        table.orderId,
      ),

      index(
        "idx_order_inventory_allocations_warehouse",
      ).on(
        table.warehouseId,
      ),
    ],
  );

export type OrderInventoryAllocationRow =
  typeof orderInventoryAllocations.$inferSelect;

export const payments =
  pgTable(
    "payments",
    {
      id:
        uuid("id")
          .primaryKey(),

      // V30: nullable; un pago pertenece a un pedido o a una suscripción.
      orderId:
        uuid("order_id")
          .references(
            () =>
              orders.id,
          ),

      subscriptionId:
        uuid("subscription_id")
          .references(
            (): AnyPgColumn =>
              subscriptions.id,
          ),

      // V35: plan comprado (pagos de suscripción) y referencia de pago (QR o glosa).
      planId:
        uuid("plan_id")
          .references(
            (): AnyPgColumn =>
              plans.id,
          ),

      paymentReference:
        varchar("payment_reference", { length: 24 }),

      method:
        varchar(
          "method",
          {
            length:
              20,
          },
        )
          .$type<
            DatabasePaymentMethod
          >()
          .notNull(),

      status:
        varchar(
          "status",
          {
            length:
              20,
          },
        )
          .$type<
            DatabasePaymentStatus
          >()
          .notNull(),

      amount:
        numeric(
          "amount",
          {
            precision:
              12,

            scale:
              2,
          },
        )
          .notNull(),

      currency:
        varchar(
          "currency",
          {
            length:
              3,
          },
        )
          .notNull(),

      provider:
        varchar(
          "provider",
          {
            length:
              80,
          },
        ),

      externalReference:
        varchar(
          "external_reference",
          {
            length:
              160,
          },
        ),

      notes:
        varchar(
          "notes",
          {
            length:
              500,
          },
        ),

      createdBy:
        uuid("created_by")
          .notNull()
          .references(
            () =>
              appUsers.id,
          ),

      processedBy:
        uuid("processed_by")
          .references(
            () =>
              appUsers.id,
          ),

      paidAt:
        timestamp(
          "paid_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        ),

      failedAt:
        timestamp(
          "failed_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        ),

      cancelledAt:
        timestamp(
          "cancelled_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        ),

      refundedAt:
        timestamp(
          "refunded_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        ),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),

      updatedAt:
        timestamp(
          "updated_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),
    },
    (table) => [
      index(
        "idx_payments_order",
      ).on(
        table.orderId,
        table.createdAt,
      ),

      index(
        "idx_payments_status",
      ).on(
        table.status,
      ),

      index(
        "idx_payments_method",
      ).on(
        table.method,
      ),

      uniqueIndex(
        "uq_payments_pending_order",
      )
        .on(
          table.orderId,
        )
        .where(
          sql`
            ${table.status}
            =
            'PENDING'
          `,
        ),

      uniqueIndex(
        "uq_payments_paid_order",
      )
        .on(
          table.orderId,
        )
        .where(
          sql`
            ${table.status}
            =
            'PAID'
          `,
        ),

      uniqueIndex(
        "uq_payments_provider_reference",
      )
        .on(
          table.provider,
          table.externalReference,
        )
        .where(
          sql`
            ${table.provider}
            is not null
            and
            ${table.externalReference}
            is not null
          `,
        ),

      check(
        "ck_payments_method",
        sql`
          ${table.method}
          in (
            'COD',
            'CASH',
            'CARD',
            'WEB',
            'QR',
            'TRANSFER'
          )
        `,
      ),

      check(
        "ck_payments_status",
        sql`
          ${table.status}
          in (
            'PENDING',
            'PENDING_REVIEW',
            'PAID',
            'FAILED',
            'CANCELLED',
            'EXPIRED',
            'REFUNDED'
          )
        `,
      ),

      check(
        "ck_payments_amount",
        sql`
          ${table.amount}
          >
          0
        `,
      ),
    ],
  );

export const paymentStatusHistory =
  pgTable(
    "payment_status_history",
    {
      id:
        uuid("id")
          .primaryKey(),

      paymentId:
        uuid("payment_id")
          .notNull()
          .references(
            () =>
              payments.id,
            {
              onDelete:
                "cascade",
            },
          ),

      fromStatus:
        varchar(
          "from_status",
          {
            length:
              20,
          },
        )
          .$type<
            DatabasePaymentStatus
          >(),

      toStatus:
        varchar(
          "to_status",
          {
            length:
              20,
          },
        )
          .$type<
            DatabasePaymentStatus
          >()
          .notNull(),

      changedBy:
        uuid("changed_by")
          .notNull()
          .references(
            () =>
              appUsers.id,
          ),

      reason:
        varchar(
          "reason",
          {
            length:
              500,
          },
        ),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),
    },
    (table) => [
      index(
        "idx_payment_history_payment",
      ).on(
        table.paymentId,
        table.createdAt,
      ),

      check(
        "ck_payment_history_from_status",
        sql`
          ${table.fromStatus}
          is null
          or
          ${table.fromStatus}
          in (
            'PENDING',
            'PENDING_REVIEW',
            'PAID',
            'FAILED',
            'CANCELLED',
            'EXPIRED',
            'REFUNDED'
          )
        `,
      ),

      check(
        "ck_payment_history_to_status",
        sql`
          ${table.toStatus}
          in (
            'PENDING',
            'PENDING_REVIEW',
            'PAID',
            'FAILED',
            'CANCELLED',
            'EXPIRED',
            'REFUNDED'
          )
        `,
      ),
    ],
  );

export const customerFavorites =
  pgTable(
    "customer_favorites",
    {
      id:
        uuid("id")
          .primaryKey(),

      customerId:
        uuid("customer_id")
          .notNull()
          .references(
            () => appUsers.id,
            {
              onDelete:
                "cascade",
            },
          ),

      productId:
        uuid("product_id")
          .notNull()
          .references(
            () => products.id,
            {
              onDelete:
                "cascade",
            },
          ),

      createdAt:
        timestamp(
          "created_at",
          {
            withTimezone:
              true,

            mode:
              "date",
          },
        )
          .notNull(),
    },
    (table) => [
      unique(
        "uq_customer_favorites_customer_product",
      ).on(
        table.customerId,
        table.productId,
      ),

      index(
        "idx_customer_favorites_customer",
      ).on(
        table.customerId,
      ),

      index(
        "idx_customer_favorites_product",
      ).on(
        table.productId,
      ),
    ],
  );

export type CustomerFavoriteRow =
  typeof customerFavorites.$inferSelect;
export type CustomerAddressRow =
  typeof customerAddresses.$inferSelect;

export type OrderRow =
  typeof orders.$inferSelect;

export type OrderItemRow =
  typeof orderItems.$inferSelect;

export type PaymentRow =
  typeof payments.$inferSelect;

export type PaymentStatusHistoryRow =
  typeof paymentStatusHistory.$inferSelect;

export type DatabasePushPlatform = "ANDROID" | "WEB";

export const pushInstallations = pgTable(
  "push_installations",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id").notNull().references(() => appUsers.id, { onDelete: "cascade" }),
    installationId: varchar("installation_id", { length: 255 }).notNull(),
    platform: varchar("platform", { length: 20 }).$type<DatabasePushPlatform>().notNull(),
    deviceLabel: varchar("device_label", { length: 160 }),
    active: boolean("active").notNull().default(true),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true, mode: "date" }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (table) => [
    unique("uq_push_installations_platform_fid").on(table.platform, table.installationId),
    index("idx_push_installations_user_active").on(table.userId, table.active),
    index("idx_push_installations_last_seen").on(table.lastSeenAt),
    check("ck_push_installations_platform", sql`${table.platform} in ('ANDROID', 'WEB')`),
  ],
);

export type PushInstallationRow = typeof pushInstallations.$inferSelect;

export type DatabaseBrandingTier = "BASIC" | "FULL_PALETTE" | "FULL";

export type DatabaseReportTier = "BASIC" | "STANDARD" | "ADVANCED";

export type DatabaseSubscriptionStatus = "TRIAL" | "ACTIVE" | "PAST_DUE" | "CANCELLED";

export interface DatabaseLoyaltyDiscounts {
  basis: "FULFILLED_AMOUNT";
  windowDays: number;
  tiers: { minAmount: number; percent: number }[];
}

export const plans = pgTable(
  "plans",
  {
    id: uuid("id").primaryKey(),
    code: varchar("code", { length: 20 }).notNull(),
    name: varchar("name", { length: 60 }).notNull(),
    description: varchar("description", { length: 300 }),
    sortOrder: integer("sort_order").notNull(),
    priceMonthly: numeric("price_monthly", { precision: 12, scale: 2 }).notNull(),
    currency: varchar("currency", { length: 3 }).notNull(),
    trialDays: integer("trial_days").notNull().default(0),
    maxCompanies: integer("max_companies"),
    maxStoresPerCompany: integer("max_stores_per_company"),
    maxProductsPerCompany: integer("max_products_per_company"),
    tryOnMonthlyPerCustomer: integer("try_on_monthly_per_customer"),
    brandingTier: varchar("branding_tier", { length: 12 }).$type<DatabaseBrandingTier>().notNull(),
    reportTier: varchar("report_tier", { length: 10 }).$type<DatabaseReportTier>().notNull(),
    reportHistoryDays: integer("report_history_days"),
    canExport: boolean("can_export").notNull(),
    canDynamicReports: boolean("can_dynamic_reports").notNull(),
    canMlDashboards: boolean("can_ml_dashboards").notNull(),
    canAiNarrative: boolean("can_ai_narrative").notNull(),
    canVoiceReports: boolean("can_voice_reports").notNull(),
    canPeriodComparison: boolean("can_period_comparison").notNull(),
    canStoreFilter: boolean("can_store_filter").notNull(),
    loyaltyDiscounts: jsonb("loyalty_discounts").$type<DatabaseLoyaltyDiscounts>(),
    /** V36: resumen de reseñas con IA. */
    canReviewAiSummary: boolean("can_review_ai_summary").notNull().default(false),
    /** V37: seguimiento de envíos con repartidor. */
    canDeliveryTracking: boolean("can_delivery_tracking").notNull().default(false),
    /** V38: cupones (PLUS+) y puntos de fidelización (MAX). */
    canCoupons: boolean("can_coupons").notNull().default(false),
    canLoyaltyPoints: boolean("can_loyalty_points").notNull().default(false),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (table) => [
    unique("uq_plans_code").on(table.code),
    check("ck_plans_branding_tier", sql`${table.brandingTier} in ('BASIC', 'FULL_PALETTE', 'FULL')`),
    check("ck_plans_report_tier", sql`${table.reportTier} in ('BASIC', 'STANDARD', 'ADVANCED')`),
  ],
);

export type PlanRow = typeof plans.$inferSelect;

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").primaryKey(),
    ownerUserId: uuid("owner_user_id").notNull().references(() => appUsers.id),
    companyId: uuid("company_id").references(() => companies.id),
    planId: uuid("plan_id").notNull().references(() => plans.id),
    status: varchar("status", { length: 12 }).$type<DatabaseSubscriptionStatus>().notNull(),
    currentPeriodStart: timestamp("current_period_start", { withTimezone: true, mode: "date" }).notNull(),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true, mode: "date" }),
    grandfathered: boolean("grandfathered").notNull().default(false),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (table) => [
    uniqueIndex("uq_subscriptions_current_owner").on(table.ownerUserId)
      .where(sql`${table.companyId} is null and ${table.status} <> 'CANCELLED'`),
    uniqueIndex("uq_subscriptions_current_company").on(table.companyId)
      .where(sql`${table.companyId} is not null and ${table.status} <> 'CANCELLED'`),
    index("idx_subscriptions_plan").on(table.planId),
    check("ck_subscriptions_status", sql`${table.status} in ('TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELLED')`),
  ],
);

export type SubscriptionRow = typeof subscriptions.$inferSelect;

export const syncChanges = pgTable("sync_changes", {
  seq: bigint("seq", { mode: "number" }).primaryKey(),
  txId: varchar("tx_id").notNull(),
  companyId: uuid("company_id").notNull(),
  entityType: varchar("entity_type", { length: 20 }).$type<"CATEGORY" | "PRODUCT" | "STORE" | "WAREHOUSE" | "CUSTOMER">().notNull(),
  entityId: uuid("entity_id").notNull(),
  op: varchar("op", { length: 10 }).$type<"UPSERT" | "DELETE">().notNull(),
  changedAt: timestamp("changed_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const syncOperations = pgTable("sync_operations", {
  clientOperationId: uuid("client_operation_id").primaryKey(),
  actorUserId: uuid("actor_user_id").notNull().references(() => appUsers.id),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  opType: varchar("op_type", { length: 30 }).notNull(),
  entityId: uuid("entity_id"),
  result: jsonb("result").$type<Record<string, unknown>>().notNull(),
  appliedAt: timestamp("applied_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

/** V32 · Definiciones guardadas del constructor de reportes (solo identificadores del catálogo). */
export const reportDefinitions = pgTable("report_definitions", {
  id: uuid("id").primaryKey(),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  createdBy: uuid("created_by").notNull().references(() => appUsers.id),
  name: varchar("name", { length: 80 }).notNull(),
  definition: jsonb("definition").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("uq_report_definitions_company_name").on(table.companyId, sql`lower(${table.name})`),
  index("idx_report_definitions_created_by").on(table.createdBy),
]);

export type ReportDefinitionRow = typeof reportDefinitions.$inferSelect;

/** V35 · Cargo QR (DEMO firmado o proveedor bancario): solo se guarda el hash del token de un solo uso. */
export const qrCharges = pgTable("qr_charges", {
  id: uuid("id").primaryKey(),
  paymentId: uuid("payment_id").notNull().unique().references(() => payments.id, { onDelete: "cascade" }),
  provider: varchar("provider", { length: 12 }).$type<"DEMO" | "OPENBCB" | "BCP">().notNull(),
  reference: varchar("reference", { length: 24 }).notNull().unique(),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 3 }).notNull(),
  tokenHash: char("token_hash", { length: 64 }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true, mode: "date" }),
  providerChargeId: varchar("provider_charge_id", { length: 120 }),
  providerQrPayload: text("provider_qr_payload"),
  pollAttempts: integer("poll_attempts").notNull().default(0),
  nextPollAt: timestamp("next_poll_at", { withTimezone: true, mode: "date" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull(),
});

export type QrChargeRow = typeof qrCharges.$inferSelect;

/** V35 · Datos de cobro por transferencia de la plataforma (fila única id = 1). */
export const platformBillingSettings = pgTable("platform_billing_settings", {
  id: smallint("id").primaryKey().default(1),
  bankName: varchar("bank_name", { length: 120 }).notNull(),
  accountHolder: varchar("account_holder", { length: 160 }).notNull(),
  accountType: varchar("account_type", { length: 40 }).notNull(),
  accountNumber: varchar("account_number", { length: 40 }).notNull(),
  taxId: varchar("tax_id", { length: 30 }),
  instructions: varchar("instructions", { length: 1000 }),
  qrStorageKey: varchar("qr_storage_key", { length: 120 }),
  isSample: boolean("is_sample").notNull().default(true),
  updatedBy: uuid("updated_by").references(() => appUsers.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull(),
});

export type PlatformBillingSettingsRow = typeof platformBillingSettings.$inferSelect;

/** V35 · Comprobantes de transferencia de pagos de plan (archivo privado). */
export const paymentTransferProofs = pgTable("payment_transfer_proofs", {
  id: uuid("id").primaryKey(),
  paymentId: uuid("payment_id").notNull().references(() => payments.id, { onDelete: "cascade" }),
  storageKey: varchar("storage_key", { length: 120 }).notNull().unique(),
  contentType: varchar("content_type", { length: 40 }).$type<"image/png" | "image/jpeg" | "image/webp" | "application/pdf">().notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  operationNumber: varchar("operation_number", { length: 60 }).notNull(),
  submittedBy: uuid("submitted_by").notNull().references(() => appUsers.id),
  submittedAt: timestamp("submitted_at", { withTimezone: true, mode: "date" }).notNull(),
  decision: varchar("decision", { length: 10 }).$type<"APPROVED" | "REJECTED">(),
  reviewedBy: uuid("reviewed_by").references(() => appUsers.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: "date" }),
  rejectionReason: varchar("rejection_reason", { length: 500 }),
}, (table) => [index("idx_transfer_proofs_payment").on(table.paymentId, table.submittedAt)]);

export type PaymentTransferProofRow = typeof paymentTransferProofs.$inferSelect;
