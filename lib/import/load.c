// A worker owns one category at a time. It takes the shared ledger lock
// only at the end, committing the CSV and its checkpoint together.
#include <sqlite3.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <zip.h>

static sqlite3 *db;
static sqlite3_stmt *insert;
static zip_t *archive;
static zip_file_t *csv;
static const char *kinds;
static size_t width, starts[32], fields, used, capacity;
static unsigned char *row;
static sqlite3_int64 rows, padding_bytes;

static void fail(const char *reason) {
  fprintf(stderr, "Import failed at record %lld: %s\n", rows + 1, reason);
  if (db)
    sqlite3_exec(db, "ROLLBACK", NULL, NULL, NULL);
  exit(1);
}
static void check(int code) {
  if (code != SQLITE_OK)
    fail(sqlite3_errmsg(db));
}
static sqlite3_stmt *prepare(const char *sql) {
  sqlite3_stmt *stmt;
  check(sqlite3_prepare_v2(db, sql, -1, &stmt, NULL));
  return stmt;
}
static void done(sqlite3_stmt *stmt) {
  if (sqlite3_step(stmt) != SQLITE_DONE)
    fail(sqlite3_errmsg(db));
  check(sqlite3_reset(stmt));
}
static void append(unsigned char c) {
  if (used == capacity) {
    if (capacity >= (1u << 26))
      fail("CSV row exceeds 64 MiB");
    capacity = capacity ? 2 * capacity : 4096;
    row = realloc(row, capacity);
    if (!row)
      fail("Out of memory");
  }
  row[used++] = c;
}

// 'd' accepts up to 18 digits, including padded numbers. 'c' accepts
// only canonical signed decimals representable by a SQLite INTEGER.
static int integer(const char *s, size_t n, char kind, sqlite3_int64 *out) {
  int negative = n && s[0] == '-' && kind == 'c';
  if (negative) {
    s++;
    n--;
  }
  if (!n || n > (kind == 'd' ? 18u : 19u))
    return 0;
  if (kind == 'c' && s[0] == '0' && (negative || n > 1))
    return 0;
  uint64_t value = 0;
  for (size_t i = 0; i < n; i++) {
    if (s[i] < '0' || s[i] > '9')
      return 0;
    value = value * 10 + (s[i] - '0');
  }
  if (value > (uint64_t)INT64_MAX + negative)
    return 0;
  *out = value > INT64_MAX ? INT64_MIN
         : negative        ? -(int64_t)value
                           : (int64_t)value;
  return 1;
}
static void finish_row(void) {
  if (fields + 1 != width)
    fail("Incorrect column count");
  starts[width] = used;
  for (size_t i = 0; i < width; i++) {
    size_t len = starts[i + 1] - starts[i];
    const char *s = row ? (const char *)row + starts[i] : "";
    // Some official fields are NUL-padded. Remove only the trailing
    // padding, never truncate non-padding text after an interior byte.
    while (len && s[len - 1] == 0) {
      len--;
      padding_bytes++;
    }
    sqlite3_int64 value;
    if ((kinds[i] == 'd' || kinds[i] == 'c') &&
        integer(s, len, kinds[i], &value))
      check(sqlite3_bind_int64(insert, i + 1, value));
    else
      check(sqlite3_bind_text(insert, i + 1, s, (int)len, SQLITE_STATIC));
  }
  done(insert);
  check(sqlite3_clear_bindings(insert));
  rows++;
  used = fields = 0;
}

// Decode Latin-1 while parsing. Quotes, escaped quotes and newlines can
// straddle any input block. No row data is emitted in diagnostics.
static void load(zip_uint64_t size) {
  enum { START, PLAIN, QUOTED, CLOSED } state = START;
  unsigned char block[128 * 1024];
  zip_uint64_t total = 0;
  int cr = 0;
  for (;;) {
    zip_int64_t n = zip_fread(csv, block, sizeof block);
    if (n < 0)
      fail(zip_file_strerror(csv));
    if (!n)
      break;
    total += n;
    for (zip_int64_t i = 0; i < n; i++) {
      unsigned char c = block[i];
      if (cr) {
        cr = 0;
        if (c == '\n')
          continue;
      }
      if (state == QUOTED) {
        if (c == '"') {
          state = CLOSED;
          continue;
        }
      } else if (state == CLOSED && c == '"') {
        state = QUOTED;
      } else if (c == ';') {
        if (++fields >= width)
          fail("Too many columns");
        starts[fields] = used;
        state = START;
        continue;
      } else if (c == '\n' || c == '\r') {
        finish_row();
        cr = c == '\r';
        state = START;
        continue;
      } else if (state == START && c == '"') {
        state = QUOTED;
        continue;
      } else {
        if (state == CLOSED)
          fail("Unexpected character after quote");
        state = PLAIN;
      }
      if (c >= 128) {
        append(0xc0 | (c >> 6));
        c = 0x80 | (c & 63);
      }
      append(c);
    }
  }
  if (total != size || state == QUOTED)
    fail("Incomplete CSV");
  if (fields || state != START)
    finish_row();
  if (zip_fclose(csv) != 0)
    fail("ZIP verification failed");
  zip_discard(archive);
}

int main(int argc, char **argv) {
  if (argc != 7)
    return 2;
  // Arguments come from the coordinator, SQL only from ../core/layout.ts.
  const char *path = argv[1], *table_db = argv[2], *ledger = argv[3],
             *name = argv[4];
  kinds = argv[5];
  width = strlen(kinds);
  if (!width || width >= 32)
    fail("Invalid schema");
  archive = zip_open(path, ZIP_RDONLY, NULL);
  zip_stat_t meta;
  if (!archive || zip_get_num_entries(archive, 0) != 1 ||
      zip_stat_index(archive, 0, 0, &meta) != 0)
    fail("Invalid ZIP");
  csv = zip_fopen_index(archive, 0, 0);
  if (!csv)
    fail("Cannot open ZIP member");
  char *member = sqlite3_mprintf("%s", meta.name);
  if (!member)
    fail("Out of memory");
  check(sqlite3_open_v2(table_db, &db, SQLITE_OPEN_READWRITE, NULL));
  sqlite3_busy_timeout(db, 60000);
  check(sqlite3_exec(
      db, "PRAGMA synchronous=FULL; PRAGMA cache_size=-65536; BEGIN IMMEDIATE",
      NULL, NULL, NULL));
  insert = prepare(argv[6]);
  if ((size_t)sqlite3_bind_parameter_count(insert) != width)
    fail("Inconsistent layout");
  load(meta.size);
  check(sqlite3_finalize(insert));
  sqlite3_stmt *attach = prepare("ATTACH ? AS ledger");
  check(sqlite3_bind_text(attach, 1, ledger, -1, SQLITE_STATIC));
  done(attach);
  check(sqlite3_finalize(attach));
  sqlite3_stmt *save =
      prepare("UPDATE ledger._cnpj_import SET rows=?,offset=size,done=1 "
              "WHERE archive=? AND id=0 AND member=? AND size=? AND crc=? AND "
              "done=0 AND offset=0");
  check(sqlite3_bind_int64(save, 1, rows));
  check(sqlite3_bind_text(save, 2, name, -1, SQLITE_STATIC));
  check(sqlite3_bind_text(save, 3, member, -1, SQLITE_STATIC));
  check(sqlite3_bind_int64(save, 4, meta.size));
  check(sqlite3_bind_int64(save, 5, meta.crc));
  done(save);
  if (sqlite3_changes(db) != 1)
    fail("Inventory changed or already committed");
  check(sqlite3_finalize(save));
  check(sqlite3_exec(db, "COMMIT", NULL, NULL, NULL));
  sqlite3_close(db);
  sqlite3_free(member);
  free(row);
  printf("%lld %lld\n", rows, padding_bytes);
  return 0;
}
