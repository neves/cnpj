import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import { loadCatalog, openDatabase, searchText, tableReader } from "./data";
import type { Asset, Release } from "./data";

const months = new Intl.DateTimeFormat("pt-BR", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

function period(tag: string) {
  return months.format(new Date(`${tag.slice(5)}-01T00:00:00Z`));
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function SQLiteViewer({ asset }: { asset: Asset }) {
  const [table, setTable] = useState("");
  const [file, setFile] = useState<File>();
  const [loaded, setLoaded] = useState<{
    file?: File;
    database?: Awaited<ReturnType<typeof openDatabase>>;
    error?: string;
  }>();

  useEffect(() => {
    const controller = new AbortController();
    let database: Awaited<ReturnType<typeof openDatabase>> | undefined;
    openDatabase(asset, file, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) {
          result.db.close();
          return;
        }
        database = result;
        setLoaded({ file, database });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setLoaded({ file, error: errorMessage(error) });
      });
    return () => {
      controller.abort();
      database?.db.close();
    };
  }, [asset, file]);

  const response = loaded?.file === file ? loaded : undefined;
  const database = response?.database;
  const tables = database?.tables ?? [];
  const activeTable =
    tables.find(({ name }) => name === table)?.name ?? tables[0]?.name;
  return (
    <section className="panel viewer" aria-labelledby="sqlite-heading">
      <div className="section-heading">
        <h2 id="sqlite-heading">{asset.name}</h2>
        {tables.length > 0 && (
          <div
            className="table-picker"
            role="group"
            aria-label="Tabela ou visão"
          >
            {tables.map(({ name, type }) => (
              <button
                key={name}
                type="button"
                aria-pressed={name === activeTable}
                onClick={() => setTable(name)}
              >
                {name}
                {type === "view" ? " (visão)" : ""}
              </button>
            ))}
          </div>
        )}
      </div>
      {response?.error ? (
        <div className="notice">
          <p className="error" role="alert">
            {response.error}
          </p>
          <div className="file-actions">
            <a href={asset.url}>Baixar do GitHub</a>
            <label>
              Abrir arquivo local
              <input
                type="file"
                accept=".sqlite,.zst"
                onChange={(event) => {
                  const selected = event.currentTarget.files?.[0];
                  if (!selected) return;
                  setTable("");
                  setFile(selected);
                }}
              />
            </label>
          </div>
        </div>
      ) : !database ? (
        <p className="notice" role="status">
          Carregando SQLite…
        </p>
      ) : !activeTable ? (
        <p className="notice">Este SQLite não contém tabelas ou visões.</p>
      ) : (
        <TableRows key={activeTable} db={database.db} name={activeTable} />
      )}
    </section>
  );
}

const rowHeight = 36;
const batchSize = 24;
const maxScrollHeight = 8_000_000;
const rowCount = new Intl.NumberFormat("pt-BR");

function TableRows({
  db,
  name,
}: {
  db: Parameters<typeof tableReader>[0];
  name: string;
}) {
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const scroll = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLTableSectionElement>(null);

  useEffect(() => {
    const element = scroll.current;
    const heading = header.current;
    if (!element || !heading) return;
    const observer = new ResizeObserver(() => {
      setViewportHeight(
        Math.max(0, element.clientHeight - heading.offsetHeight),
      );
      setScrollTop(element.scrollTop);
    });
    observer.observe(element);
    observer.observe(heading);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const timeout = setTimeout(() => {
      const next = searchText(input.trim());
      if (next === search) return;
      if (scroll.current) scroll.current.scrollTop = 0;
      setScrollTop(0);
      setSearch(next);
    }, 180);
    return () => clearTimeout(timeout);
  }, [input, search]);

  const setup = useMemo(() => {
    try {
      return { reader: tableReader(db, name) };
    } catch (error) {
      return { error: errorMessage(error) };
    }
  }, [db, name]);
  const filtered = useMemo(() => {
    try {
      return { result: setup.reader?.filter(search) };
    } catch (error) {
      return { error: errorMessage(error) };
    }
  }, [setup, search]);
  const count = filtered.result?.count ?? 0;
  const logicalHeight = count * rowHeight;
  const virtualHeight = Math.min(logicalHeight, maxScrollHeight);
  const scrollRange = Math.max(0, virtualHeight - viewportHeight);
  const currentTop = Math.min(scrollTop, scrollRange);
  const logicalTop =
    scrollRange > 0
      ? (currentTop * (logicalHeight - viewportHeight)) / scrollRange
      : 0;
  const firstVisible = Math.floor(logicalTop / rowHeight);
  const start = Math.max(
    0,
    (Math.floor(firstVisible / batchSize) - 1) * batchSize,
  );
  const limit = Math.ceil(viewportHeight / rowHeight) + 3 * batchSize;
  const windowRows = useMemo(() => {
    try {
      return { rows: filtered.result?.read(start, limit) ?? [] };
    } catch (error) {
      return { error: errorMessage(error), rows: [] };
    }
  }, [filtered, start, limit]);
  const error = setup.error ?? filtered.error ?? windowRows.error;
  const columns = setup.reader?.columns ?? [];
  const maxSpacer = Math.max(
    0,
    virtualHeight - windowRows.rows.length * rowHeight,
  );
  const before = Math.min(
    maxSpacer,
    Math.max(0, currentTop - (logicalTop - start * rowHeight)),
  );
  const after = maxSpacer - before;
  const total = setup.reader?.total ?? 0;

  return (
    <>
      <div className="table-toolbar">
        <h3>
          {name}
          {setup.reader &&
            ` · ${rowCount.format(total)} ${total === 1 ? "linha" : "linhas"}`}
        </h3>
        <label className="table-search">
          Buscar nas linhas
          <input
            type="search"
            value={input}
            onChange={(event) => setInput(event.target.value)}
          />
        </label>
        {search && !error && (
          <span className="table-matches" role="status">
            {rowCount.format(count)} {count === 1 ? "resultado" : "resultados"}
          </span>
        )}
      </div>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      <div
        className="table-scroll"
        ref={scroll}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        tabIndex={0}
        role="region"
        aria-label={`Dados de ${name}`}
      >
        {!error && (
          <table
            aria-rowcount={count + 1}
            style={
              {
                minWidth: columns.length * 165,
                "--row-height": `${rowHeight}px`,
              } as React.CSSProperties
            }
          >
            <thead ref={header}>
              <tr aria-rowindex={1}>
                {columns.map((column) => (
                  <th key={column} scope="col" title={column}>
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {before > 0 && (
                <tr aria-hidden="true" className="table-spacer">
                  <td colSpan={columns.length} style={{ height: before }} />
                </tr>
              )}
              {windowRows.rows.map((row, index) => (
                <tr
                  key={start + index}
                  aria-rowindex={start + index + 2}
                  className={(start + index) % 2 ? "striped" : undefined}
                >
                  {row.map((value, column) => (
                    <td
                      key={column}
                      title={value === null ? undefined : String(value)}
                    >
                      {value === null ? (
                        <span className="null">NULL</span>
                      ) : value === "" ? (
                        <span className="null">""</span>
                      ) : (
                        value
                      )}
                    </td>
                  ))}
                </tr>
              ))}
              {after > 0 && (
                <tr aria-hidden="true" className="table-spacer">
                  <td colSpan={columns.length} style={{ height: after }} />
                </tr>
              )}
              {!count && (
                <tr>
                  <td colSpan={columns.length}>
                    {search ? "Nenhuma linha encontrada." : "Nenhuma linha."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

function App() {
  const [response, setResponse] = useState<{
    data?: Release[];
    error?: string;
  }>();
  useEffect(() => {
    const controller = new AbortController();
    loadCatalog(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResponse({ data });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setResponse({ error: errorMessage(error) });
      });
    return () => controller.abort();
  }, []);
  const [releaseTag, setReleaseTag] = useState("");
  const [assetId, setAssetId] = useState<number>();
  const releases = response?.data ?? [];
  const release = releases.find(({ tag }) => tag === releaseTag);
  const asset = release?.assets.find(({ id }) => id === assetId);

  return (
    <>
      <header className="top">
        <div className="top-inner">
          <div>
            <h1>Explorador CNPJ</h1>
            <p>Arquivos SQLite das releases públicas · até 50 MB</p>
          </div>
          <a
            href="https://github.com/neves/cnpj/releases"
            target="_blank"
            rel="noreferrer"
          >
            Releases no GitHub ↗
          </a>
        </div>
      </header>
      <main>
        <aside className="panel releases" aria-labelledby="releases-heading">
          <h2 id="releases-heading">Releases</h2>
          {response?.error ? (
            <p className="notice error" role="alert">
              {response.error}
            </p>
          ) : !response ? (
            <p className="notice" role="status">
              Carregando releases…
            </p>
          ) : !releases.length ? (
            <p className="notice">Nenhuma release disponível.</p>
          ) : (
            <ul>
              {releases.map(({ tag, assets }) => (
                <li key={tag}>
                  <button
                    aria-pressed={tag === releaseTag}
                    onClick={() => {
                      setReleaseTag(tag);
                      setAssetId(undefined);
                    }}
                  >
                    <span>{period(tag)}</span>
                    <span className="count">{assets.length}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
        <div className="workspace">
          <section className="panel files" aria-labelledby="files-heading">
            <div className="section-heading">
              <h2 id="files-heading">
                {release ? period(release.tag) : "Arquivos SQLite"}
              </h2>
              {release && (
                <span>
                  {release.assets.length}{" "}
                  {release.assets.length === 1 ? "arquivo" : "arquivos"}
                </span>
              )}
            </div>
            {!release ? (
              <p className="notice">
                Selecione uma release para listar os arquivos.
              </p>
            ) : !release.assets.length ? (
              <p className="notice">
                Nenhum SQLite de até 50 MB nesta release.
              </p>
            ) : (
              <ul>
                {release.assets.map((file) => (
                  <li key={file.id}>
                    <button
                      aria-pressed={file.id === assetId}
                      onClick={() => setAssetId(file.id)}
                    >
                      <span className="filename">{file.name}</span>
                      <span className="file-size">
                        {file.size >= 1_000_000
                          ? `${number.format(file.size / 1_000_000)} MB`
                          : `${number.format(file.size / 1_000)} kB`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {asset && <SQLiteViewer key={asset.id} asset={asset} />}
        </div>
      </main>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
