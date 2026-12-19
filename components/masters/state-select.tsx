import * as React from "react";
import { NativeSelect } from "@/components/ui/input";
import { GST_STATES } from "@/lib/gstin";

const OPTIONS = Object.entries(GST_STATES).filter(([c]) => c !== "97" && c !== "99").sort((a, b) => a[1].localeCompare(b[1]));

export const StateSelect = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function StateSelect(props, ref) {
  return (
    <NativeSelect ref={ref} {...props}>
      <option value="">Select state…</option>
      {OPTIONS.map(([code, name]) => <option key={code} value={code}>{code} · {name}</option>)}
    </NativeSelect>
  );
});
