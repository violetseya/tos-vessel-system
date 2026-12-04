-- Add only the two structures documented by the supplied vessel structure PPT.
-- Existing data is preserved. is_oog_restricted defaults to false for existing slots.
ALTER TABLE "vessel_slot"
ADD COLUMN "is_oog_restricted" INTEGER NOT NULL DEFAULT 0
CHECK ("is_oog_restricted" IN (0, 1));

CREATE TABLE "vessel_hatch_cover" (
    "hatch_cover_id" TEXT NOT NULL,
    "bay_id" TEXT NOT NULL,
    "hatch_cover_no" INTEGER NOT NULL,
    "row_no_set" TEXT NOT NULL,
    CONSTRAINT "vessel_hatch_cover_pkey"
        PRIMARY KEY (hatch_cover_id),
    CONSTRAINT "vessel_hatch_cover_unique"
        UNIQUE (bay_id, hatch_cover_no),
    CONSTRAINT "vessel_hatch_cover_bay_id_fkey"
        FOREIGN KEY (bay_id)
        REFERENCES vessel_bay(vessel_bay_id)
        ON UPDATE CASCADE ON DELETE CASCADE
);
