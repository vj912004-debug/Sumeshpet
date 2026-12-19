# Conventions

- **IDs**: cuid. Every business table has `createdAt, updatedAt, createdById, updatedById, companyId, branchId?`.
- **Money** `Decimal(18,2)`, **quantity** `Decimal(18,3)`. Never JS floats; use `decimal.js` for maths and `formatINR()` for display (`₹1,23,456.00`).
- **Dates** are shown as `DD-MM-YYYY` in **Asia/Kolkata** (`formatDate`, `formatDateTime`, `parseDate`). FY runs April–March (`fyCode` gives `26-27`).
- **Masters** soft-delete via `isActive`. **Posted documents** are never deleted, only cancelled with a reason.
- **Server actions** return `ActionResult` (`{ok:true,data}` or `{ok:false,error,fieldErrors}`) and write plain-language errors.
- **GSTIN**: always use `validateGstin()` (format, state code, checksum). PAN = characters 3–12.
- **Monospace** (`DocNo`, `font-mono`) for document numbers, serials, GSTIN and grid amounts.
- **Client state**: Zustand for UI only. Business data comes from the server.
- **Tests**: domain logic in `lib/` gets Vitest tests; each phase adds at least one Playwright flow.
