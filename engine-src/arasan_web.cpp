// Arasan for the browser: one single-threaded engine inside a Web Worker.
// Commands arrive as UCI text; each batch runs to completion on the calling thread
// (a search stops by depth or movetime), and every output line is handed to JS.
#include <emscripten.h>
#include <iostream>
#include <memory>
#include <sstream>
#include <streambuf>
#include <string>

#include "attacks.h"
#include "bitutil.h"
#include "board.h"
#include "chess.h"
#include "globals.h"
#include "options.h"
#include "protocol.h"
#include "search.h"

EM_JS(void, sf_emit, (const char *line), {
  Module.onLine(UTF8ToString(line));
});

namespace {
class LineBuffer : public std::streambuf {
  std::string line;
protected:
  int overflow(int c) override {
    if (c == EOF) return 0;
    if (c == '\n') { sf_emit(line.c_str()); line.clear(); }
    else line.push_back(static_cast<char>(c));
    return c;
  }
  std::streamsize xsputn(const char *s, std::streamsize n) override {
    for (std::streamsize i = 0; i < n; ++i) overflow(s[i]);
    return n;
  }
};

LineBuffer outputBuffer;
std::stringstream inputStream;
Board *board = nullptr;
Protocol *protocol = nullptr;
}

extern "C" {

EMSCRIPTEN_KEEPALIVE int sf_init() {
  if (protocol) return 1;
  std::cout.rdbuf(&outputBuffer);
  std::cerr.rdbuf(&outputBuffer);
  std::cin.rdbuf(inputStream.rdbuf());
  BitUtils::init();
  Board::init();
  if (!globals::initOptions(false, nullptr, false, false)) return 0;
  globals::options.book.book_enabled = false;
  globals::options.book.eco_enabled = false;
  Attacks::init();
  Search::init();
  globals::gameMoves = new MoveArray();
  globals::eco = new ECO();
  globals::polling_terminated = false;
  board = new Board();
  protocol = new Protocol(*board, false, false, false, false);
  return 1;
}

// Runs newline-separated UCI commands to completion. A "go" searches on this thread.
EMSCRIPTEN_KEEPALIVE void sf_run(const char *commands) {
  if (!protocol) return;
  inputStream.clear();
  inputStream.str(std::string(commands) + "\n");
  std::cin.clear();
  globals::polling_terminated = false;
  protocol->poll(globals::polling_terminated);
  std::cout.flush();
}

}
