#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>
static int enviar(int fd, const char *p, size_t n) {
  while (n) {
    ssize_t r = write(fd, p, n);
    if (r < 0 && errno == EINTR)
      continue;
    if (r <= 0)
      return -1;
    p += r;
    n -= r;
  }
  return 0;
}
int main(int argc, char **argv) {
  const char *dir = getenv("XDG_RUNTIME_DIR");
  if (argc != 2 || strlen(argv[1]) > 18 || strchr(argv[1], '\n')) {
    fputs("Uso: cnpj <CNPJ>\n", stderr);
    return 2;
  }
  struct sockaddr_un a = {.sun_family = AF_UNIX};
  if (!dir || snprintf(a.sun_path, sizeof a.sun_path, "%s/cnpj-c032.sock",
                       dir) >= (int)sizeof a.sun_path) {
    fputs("XDG_RUNTIME_DIR inválido\n", stderr);
    return 3;
  }
  int fd = socket(AF_UNIX, SOCK_STREAM, 0);
  if (fd < 0 || connect(fd, (struct sockaddr *)&a, sizeof a)) {
    perror("Servidor C032");
    return 3;
  }
  char buf[8192];
  size_t n = strlen(argv[1]);
  memcpy(buf, argv[1], n);
  buf[n] = '\n';
  if (enviar(fd, buf, n + 1))
    return 3;
  n = 0;
  while (n < sizeof buf) {
    ssize_t r = read(fd, buf + n, sizeof buf - n);
    if (r < 0 && errno == EINTR)
      continue;
    if (r <= 0)
      return 3;
    n += r;
    if (buf[n - 1] == '\n')
      break;
  }
  if (buf[n - 1] != '\n')
    return 3;
  if (buf[0] == 'i') {
    fputs("CNPJ inválido\n", stderr);
    return 2;
  }
  if (enviar(1, buf, n))
    return 3;
  return buf[0] == 'n' ? 1 : 0;
}
