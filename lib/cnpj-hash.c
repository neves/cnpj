#include <sqlite3ext.h>
SQLITE_EXTENSION_INIT1
#include <stdint.h>
#include <string.h>
#include <xxhash.h>

// A one-byte SQLite type tag precedes every value. Integers and doubles
// have eight bytes, text and blobs have a four-byte length followed by data.
// The encoding is local to this cache. Its version includes byte order.
static void row_hash(sqlite3_context *ctx, int argc, sqlite3_value **argv) {
    unsigned char local[1024], *buf = local;
    size_t used = 0, capacity = sizeof local;
    for (int i = 0; i < argc; ++i) {
        sqlite3_value *v = argv[i];
        int type = sqlite3_value_type(v);
        const void *bytes = NULL;
        uint32_t size = 0;
        if (type == SQLITE_TEXT || type == SQLITE_BLOB) {
            bytes = type == SQLITE_TEXT ? sqlite3_value_text(v) : sqlite3_value_blob(v);
            size = sqlite3_value_bytes(v);
            if (!bytes && (type == SQLITE_TEXT || size)) goto oom;
        }
        uint64_t required = (uint64_t)used + 9 + size;
        if (required > capacity) {
            if (required > INT32_MAX) {
                sqlite3_result_error_toobig(ctx);
                goto done;
            }
            unsigned char *next = sqlite3_malloc64(required * 2);
            if (!next) goto oom;
            memcpy(next, buf, used);
            if (buf != local) sqlite3_free(buf);
            buf = next;
            capacity = required * 2;
        }
        buf[used++] = (unsigned char)type;
        if (type == SQLITE_INTEGER) {
            sqlite3_int64 value = sqlite3_value_int64(v);
            memcpy(buf + used, &value, 8);
            used += 8;
        } else if (type == SQLITE_FLOAT) {
            double value = sqlite3_value_double(v);
            if (value == 0) value = 0; // SQLite treats -0.0 and +0.0 as equal.
            memcpy(buf + used, &value, 8);
            used += 8;
        } else if (type != SQLITE_NULL) {
            memcpy(buf + used, &size, 4);
            used += 4;
            if (size) memcpy(buf + used, bytes, size);
            used += size;
        }
    }
    sqlite3_result_int64(ctx, (sqlite3_int64)XXH3_64bits(buf, used));
    goto done;
oom:
    sqlite3_result_error_nomem(ctx);
done:
    if (buf != local) sqlite3_free(buf);
}

// One scan per connection. mark_root(key) always admits the row, even if
// its key disables the bitmap. mark_root() returns the completed map or NULL.
#define ROOT_COUNT 100000000
typedef struct {
    unsigned char *bits;
    int invalid;
} RootMap;

static void free_map(void *data) {
    RootMap *map = data;
    sqlite3_free(map->bits);
    sqlite3_free(map);
}

static void mark_root(sqlite3_context *ctx, int argc, sqlite3_value **argv) {
    RootMap *map = sqlite3_user_data(ctx);
    if (argc > 1) {
        sqlite3_result_error(ctx, "mark_root expects zero or one argument", -1);
        return;
    }
    if (!map->invalid && !map->bits) {
        map->bits = sqlite3_malloc(ROOT_COUNT / 8);
        if (!map->bits) {
            sqlite3_result_error_nomem(ctx);
            return;
        }
        memset(map->bits, 0, ROOT_COUNT / 8);
    }
    if (!argc) {
        if (map->invalid) sqlite3_result_null(ctx);
        else sqlite3_result_blob(ctx, map->bits, ROOT_COUNT / 8, SQLITE_TRANSIENT);
        return;
    }
    if (!map->invalid) {
        int type = sqlite3_value_type(argv[0]);
        double n = sqlite3_value_double(argv[0]);
        if ((type != SQLITE_INTEGER && type != SQLITE_FLOAT) ||
            !(n >= 0 && n < ROOT_COUNT) || n != (int)n) {
            map->invalid = 1;
        } else {
            int root = (int)n;
            map->bits[root >> 3] |= 1u << (root & 7);
        }
    }
    sqlite3_result_int(ctx, 1);
}

int sqlite3_extension_init(sqlite3 *db, char **error, const sqlite3_api_routines *api) {
    SQLITE_EXTENSION_INIT2(api);
    (void)error;
    int rc = sqlite3_create_function(db, "cnpj_hash", -1,
        SQLITE_UTF8 | SQLITE_DETERMINISTIC | SQLITE_INNOCUOUS,
        NULL, row_hash, NULL, NULL);
    if (rc != SQLITE_OK) return rc;
    RootMap *map = sqlite3_malloc(sizeof *map);
    if (!map) return SQLITE_NOMEM;
    *map = (RootMap){0};
    return sqlite3_create_function_v2(db, "mark_root", -1,
        SQLITE_UTF8 | SQLITE_DIRECTONLY, map, mark_root, NULL, NULL, free_map);
}
