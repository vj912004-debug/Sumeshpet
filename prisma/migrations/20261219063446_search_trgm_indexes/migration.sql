-- Fuzzy global search (pg_trgm)
CREATE INDEX IF NOT EXISTS "Customer_name_trgm" ON "Customer" USING gin ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Item_name_trgm" ON "Item" USING gin ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Item_code_trgm" ON "Item" USING gin ("code" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Vendor_name_trgm" ON "Vendor" USING gin ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "SalesDoc_docNo_trgm" ON "SalesDoc" USING gin ("docNo" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Lead_companyName_trgm" ON "Lead" USING gin ("companyName" gin_trgm_ops);
