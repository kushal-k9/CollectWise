import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/common/FormError";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { errorMessage } from "@/services/http";
import { invoicesService } from "@/services/invoices";
import { queryKeys } from "@/services/queryKeys";
import type { ImportResult } from "@/types/api";
import { downloadTextFile, formatFileSize } from "@/utils/csv";

interface InvoiceImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function InvoiceImportDialog({ open, onOpenChange }: InvoiceImportDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <ImportFlow onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function ImportFlow({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);

  const template = useMutation({
    mutationFn: invoicesService.importTemplate,
    onSuccess: (csv) => downloadTextFile("invoice-import-template.csv", csv),
    onError: (error) => toast.error(errorMessage(error)),
  });

  // The file is validated on the server first; nothing is written until the second step.
  const check = useMutation({ mutationFn: (selected: File) => invoicesService.importCsv(selected, true) });

  const confirm = useMutation({
    mutationFn: (selected: File) => invoicesService.importCsv(selected, false),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
      ]);
      toast.success(
        `Imported ${result.imported_invoices} invoices` +
          (result.created_customers > 0 ? ` and created ${result.created_customers} customers` : ""),
      );
      onDone();
    },
  });

  const chooseFile = (selected: File | null) => {
    setFile(selected);
    check.reset();
    confirm.reset();
  };

  const preview = check.data;
  const readyToImport = file !== null && preview !== undefined && preview.failed_rows === 0 && preview.total_rows > 0;
  const busy = check.isPending || confirm.isPending;

  return (
    <>
      <DialogHeader
        title="Import invoices from CSV"
        description="The file is checked first. Nothing is saved unless every row is valid."
      />
      <DialogBody className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2.5">
          <p className="text-[13px] text-zinc-600">Use the template so the column names match.</p>
          <Button size="sm" onClick={() => template.mutate()} disabled={template.isPending}>
            <Download />
            Download template
          </Button>
        </div>

        <div>
          <label htmlFor="import_file" className="text-[13px] font-medium text-zinc-800">
            CSV file
          </label>
          <input
            id="import_file"
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
            className="mt-1.5 block w-full text-[13px] text-zinc-700 file:mr-3 file:h-8 file:rounded-md file:border file:border-solid file:border-zinc-300 file:bg-white file:px-3 file:text-[13px] file:font-medium file:text-zinc-800 hover:file:bg-zinc-50"
          />
          {file ? (
            <p className="mt-1 text-xs text-zinc-500">
              {file.name} · {formatFileSize(file.size)}
            </p>
          ) : null}
        </div>

        <FormError error={check.error ?? confirm.error} />
        {preview ? <ImportPreview result={preview} /> : null}
      </DialogBody>
      <DialogFooter>
        <Button onClick={onDone} disabled={busy}>
          Cancel
        </Button>
        {readyToImport ? (
          <Button variant="primary" disabled={busy} onClick={() => confirm.mutate(file)}>
            {confirm.isPending ? "Importing…" : `Import ${preview.imported_invoices} invoices`}
          </Button>
        ) : (
          <Button variant="primary" disabled={!file || busy} onClick={() => file && check.mutate(file)}>
            {check.isPending ? "Checking…" : "Check file"}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}

function ImportPreview({ result }: { result: ImportResult }) {
  if (result.total_rows === 0) {
    return <p className="text-[13px] text-zinc-600">The file has a header but no invoice rows.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Rows in file", value: result.total_rows },
          { label: "Invoices to import", value: result.imported_invoices },
          { label: "New customers", value: result.created_customers },
          { label: "Rows with errors", value: result.failed_rows },
        ].map((item) => (
          <div key={item.label} className="rounded-md border border-zinc-200 px-3 py-2">
            <dt className="text-xs text-zinc-500">{item.label}</dt>
            <dd className="text-base font-semibold text-zinc-900 tabular-nums">{item.value}</dd>
          </div>
        ))}
      </dl>

      {result.failed_rows === 0 ? (
        <p className="text-[13px] text-zinc-600">Every row is valid. Nothing has been saved yet.</p>
      ) : (
        <>
          <p className="text-[13px] text-zinc-600">
            Correct the rows below in your file, then choose it again. No invoices were imported.
          </p>
          <div className="max-h-64 overflow-auto rounded-md border border-zinc-200">
            <table aria-label="Rows with errors" className="w-full border-collapse text-[13px]">
              <thead>
                <tr>
                  {["Row", "Field", "Problem"].map((heading) => (
                    <th
                      key={heading}
                      scope="col"
                      className="sticky top-0 h-8 border-b border-zinc-200 bg-zinc-50 px-3 text-left text-xs font-medium text-zinc-500"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.errors.map((error, index) => (
                  <tr key={`${error.row}-${error.field}-${index}`} className="border-b border-zinc-100 last:border-0">
                    <td className="w-16 px-3 py-1.5 text-zinc-600 tabular-nums">{error.row}</td>
                    <td className="w-40 px-3 py-1.5 font-mono text-xs text-zinc-700">{error.field ?? "—"}</td>
                    <td className="px-3 py-1.5 text-zinc-900">{error.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
