import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TableSearch, LocalizedTableText } from "./table-search";

export interface ColumnDef<T> {
  key: string;
  header: string;
  render?: (item: T) => React.ReactNode;
}

interface DataTableProps<T> {
  columns: ColumnDef<T>[];
  data: T[];
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyMessage?: string;
  searchKey?: string;
  renderMobileCard?: (item: T) => React.ReactNode;
}

function getSearchText(item: any): string {
  return Object.entries(item)
    .map(([_, v]) => {
      if (v === null || v === undefined) return "";
      if (typeof v === "object") {
        const parts: string[] = [];
        if ("name" in v && typeof (v as any).name === "string") parts.push((v as any).name);
        if ("title" in v && typeof (v as any).title === "string") parts.push((v as any).title);
        if ("fullName" in v && typeof (v as any).fullName === "string") parts.push((v as any).fullName);
        if ("assetNumber" in v && typeof (v as any).assetNumber === "string") parts.push((v as any).assetNumber);
        return parts.join(" ");
      }
      return String(v);
    })
    .join(" ")
    .toLowerCase();
}

export function DataTable<T extends Record<string, any>>({
  columns,
  data,
  searchable = false,
  searchPlaceholder,
  emptyMessage,
  searchKey,
  renderMobileCard,
}: DataTableProps<T>) {
  const isSearchable = searchable || Boolean(searchKey) || Boolean(searchPlaceholder);

  const tableContent = (
    <div className="space-y-3">
      {renderMobileCard && (
        <div className="space-y-3 md:hidden">
          {data.length === 0 ? (
            <div className="rounded-xl border border-dashed bg-card p-6 text-center text-sm text-muted-foreground">
              {emptyMessage ?? <LocalizedTableText messageKey="noResults" />}
            </div>
          ) : (
            <>
              {data.map((item, i) => (
                <div key={item.id || i} data-search-row={getSearchText(item)}>
                  {renderMobileCard(item)}
                </div>
              ))}
              <div
                data-no-results
                style={{ display: "none" }}
                className="rounded-xl border border-dashed bg-card p-6 text-center text-sm text-muted-foreground"
              >
                <LocalizedTableText messageKey="noMatchingRecords" />
              </div>
            </>
          )}
        </div>
      )}

      <div className={renderMobileCard ? "hidden md:block rounded-md border bg-card overflow-hidden" : "rounded-md border bg-card overflow-hidden"}>
        <Table>
          <TableHeader>
            <TableRow>
              {columns.map((column) => (
                <TableHead key={column.key}>{column.header}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-24 text-center">
                  {emptyMessage ?? <LocalizedTableText messageKey="noResults" />}
                </TableCell>
              </TableRow>
            ) : (
              <>
                {data.map((item, i) => (
                  <TableRow
                    key={item.id || i}
                    data-search-row={getSearchText(item)}
                  >
                    {columns.map((column) => (
                      <TableCell key={column.key}>
                        {column.render ? column.render(item) : item[column.key]}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
                <TableRow data-no-results style={{ display: "none" }}>
                  <TableCell colSpan={columns.length} className="h-24 text-center text-muted-foreground">
                    <LocalizedTableText messageKey="noMatchingRecords" />
                  </TableCell>
                </TableRow>
              </>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );

  if (isSearchable) {
    return (
      <TableSearch placeholder={searchPlaceholder} emptyMessage={emptyMessage}>
        {tableContent}
      </TableSearch>
    );
  }

  return tableContent;
}

