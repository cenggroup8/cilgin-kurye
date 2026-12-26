// The Wi-Fi networks the board remembers, and which one it tries next (src/wifi_list.h).
#include <cstdio>

#include "../src/wifi_list.h"

using namespace wifi;

static int checks = 0, failed = 0;
#define CHECK(ok) (checks++, (ok) ? void() : (failed++, void(std::printf("FAILED line %d: %s\n", __LINE__, #ok))))

int main() {
  {  // The newest network is first, with its newest password. Only a real change is written to flash.
    KnownList k;
    CHECK(k.remember("ev", "1"));
    CHECK(k.remember("okul", "2"));
    CHECK(!k.remember("okul", "2"));
    CHECK(k.remember("ev", "3"));
    CHECK(k.all().size() == 2 && k.all()[0].ssid == "ev" && k.all()[0].pass == "3");
    CHECK(!k.remember("", "x"));
    CHECK(k.forget("ev") && !k.forget("ev") && !k.find("ev"));
  }
  {  // A full list drops the oldest network.
    KnownList k;
    for (int i = 0; i < 10; i++) k.remember("ag" + std::to_string(i), "");
    CHECK(k.all().size() == KnownList::MAX);
    CHECK(k.find("ag9") && k.find("ag2") && !k.find("ag1"));
  }
  {  // Reading from flash keeps the order.
    KnownList k;
    k.append("a", "1");
    k.append("b", "2");
    k.append("a", "9");
    k.append("", "9");
    CHECK(k.all().size() == 2 && k.all()[0].ssid == "a" && k.all()[0].pass == "1");
  }
  {  // Next: known, visible, not tried yet; the last used one before a stronger one.
    KnownList k;
    k.remember("umutcan", "1");
    k.remember("ev", "2");
    k.remember("selim", "3");
    const std::vector<Seen> seen = {{"komsu", -30, true}, {"umutcan", -40, true}, {"selim", -70, true}};
    CHECK(k.next(seen, {})->ssid == "selim");
    CHECK(k.next(seen, {"selim"})->ssid == "umutcan");
    CHECK(k.next(seen, {"selim", "umutcan"}) == nullptr);
    CHECK(k.next({}, {}) == nullptr);
  }
  {  // A scan names every network once, the strongest first, without hidden ones.
    const auto s = tidy({{"a", -80, true}, {"", -10, true}, {"b", -50, false}, {"a", -40, true}});
    CHECK(s.size() == 2 && s[0].ssid == "a" && s[0].rssi == -40 && s[1].ssid == "b" && !s[1].locked);
  }
  {  // A phone keyboard types a curly quote; the network has a straight one (or the other way round).
    const std::vector<Seen> seen = {{"Selim's Galaxy S22", -50, true}};
    CHECK(matchTyped("Selim\u2019s Galaxy S22", seen) == "Selim's Galaxy S22");
    CHECK(matchTyped("Selim\u2018s Galaxy S22", seen) == "Selim's Galaxy S22");
    CHECK(matchTyped("Selim", seen) == "Selim");
    CHECK(matchTyped("Ay\u2019", {{"Ay'", -40, true}, {"Ay\u2019", -60, true}}) == "Ay\u2019");
  }
  CHECK(jsonText("a\"b\\c\n\u00e7") == "a\\\"b\\\\c\\u000a\u00e7");
  std::printf("%d checks, %d failed\n", checks, failed);
  return failed ? 1 : 0;
}
