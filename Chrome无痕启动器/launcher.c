#include <unistd.h>
int main(void) {
  execl("/usr/bin/open", "open", "-n", "-a", "/Applications/Google Chrome.app", "--args", "--incognito", "--new-window", (char *)0);
  return 1;
}
