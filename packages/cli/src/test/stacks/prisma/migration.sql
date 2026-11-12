-- Test only: the pull request's migration, run on base.sql as one multi-statement query, as Prisma
-- sends a migration.sql. Written for bfloo's tests in Prisma Migrate's style; a line marked
-- `by hand:` is what a team adds to the file Prisma wrote (as of 2026-11-12).

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CARD', 'TRANSFER');

-- AlterEnum
ALTER TYPE "AppointmentStatus" ADD VALUE 'NO_SHOW';
-- Left out (as of 2026-11-12): Prisma's way of removing a label, a new type the column moves to.
-- In one database diffSnapshots tells it as the type removed and added, and the column's type as
-- changed from a name to the same name.

-- by hand: a type renamed, then one of its labels
ALTER TYPE "Allergen" RENAME TO "Allergy";
ALTER TYPE "Allergy" RENAME VALUE 'Flea bite' TO 'Flea bites';

-- DropForeignKey
ALTER TABLE "Note" DROP CONSTRAINT "Note_petId_fkey";
ALTER TABLE "billing"."Invoice" DROP CONSTRAINT "Invoice_appointmentId_fkey";
ALTER TABLE "Pet" DROP CONSTRAINT "Pet_clinicId_fkey";

-- by hand: the key is dropped and made again unchanged (it pairs with the AddForeignKey below)
ALTER TABLE "Appointment" DROP CONSTRAINT "Appointment_petId_fkey";

-- DropIndex
DROP INDEX "Appointment_petId_idx";
DROP INDEX "Pet_ownerId_name_idx";

-- by hand: the index is dropped and made again unchanged (it pairs with the CreateIndex below)
DROP INDEX "Pet_createdAt_idx";

-- AlterTable
ALTER TABLE "Clinic" ADD COLUMN "phone" TEXT;
ALTER TABLE "Pet" DROP COLUMN "photo",
ALTER COLUMN "weightKg" SET NOT NULL;
ALTER TABLE "Treatment" DROP COLUMN "title",
ADD COLUMN "name" TEXT NOT NULL;
ALTER TABLE "Appointment" ALTER COLUMN "durationMinutes" SET DATA TYPE BIGINT;
ALTER TABLE "Prescription" ALTER COLUMN "drug" DROP NOT NULL,
ALTER COLUMN "refills" SET DEFAULT 1;
ALTER TABLE "Staff" ALTER COLUMN "hourlyRate" SET DEFAULT 0,
ALTER COLUMN "order" DROP DEFAULT;
ALTER TABLE "billing"."Payment" ADD COLUMN "method" "PaymentMethod" NOT NULL DEFAULT 'CARD';
ALTER TABLE "supply_item" DROP CONSTRAINT "supply_item_pkey",
ADD CONSTRAINT "supply_item_pkey" PRIMARY KEY ("clinicId", "id");

-- by hand: the default is set to the value it already has
ALTER TABLE "Staff" ALTER COLUMN "active" SET DEFAULT false;

-- by hand: a column renamed, a table renamed that three foreign keys point at, a table moved
ALTER TABLE "Clinic" RENAME COLUMN "openedOn" TO "foundedOn";
ALTER TABLE "Owner" RENAME TO "Client";
ALTER TABLE "Coupon" SET SCHEMA "billing";

-- by hand: a check
ALTER TABLE "Treatment" ADD CONSTRAINT "Treatment_basePrice_positive_check" CHECK ("basePrice" >= 0);

-- CreateTable
CREATE TABLE "Vaccination" (
    "id" TEXT NOT NULL,
    "petId" TEXT NOT NULL,
    "vaccine" TEXT NOT NULL,
    "givenOn" DATE NOT NULL,

    CONSTRAINT "Vaccination_pkey" PRIMARY KEY ("id")
);

-- DropTable
DROP TABLE "Note";

-- CreateIndex
CREATE UNIQUE INDEX "Clinic_name_key" ON "Clinic"("name");
CREATE INDEX "Pet_species_idx" ON "Pet"("species");
CREATE INDEX "Pet_ownerId_name_idx" ON "Pet"("ownerId", "species");
-- by hand: the same as in base.sql
CREATE INDEX "Pet_createdAt_idx" ON "Pet"("createdAt" DESC);

-- RenameIndex
ALTER INDEX "Treatment_code_key" RENAME TO "Treatment_sku_key";

-- AddForeignKey
ALTER TABLE "Pet" ADD CONSTRAINT "Pet_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- by hand: the same as in base.sql
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Prescription" ADD CONSTRAINT "Prescription_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "Treatment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Vaccination" ADD CONSTRAINT "Vaccination_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RenameForeignKey
ALTER TABLE "Staff" RENAME CONSTRAINT "Staff_clinicId_fkey" TO "Staff_clinic_fkey";
