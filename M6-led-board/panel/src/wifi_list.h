// Hatirlanan Wi-Fi aglari ve siradaki agin secimi. Arduino'ya bagli degil: test/ bilgisayarda dener.
#pragma once
#include <algorithm>
#include <cstdint>
#include <string>
#include <vector>

namespace wifi {

struct Known {
  std::string ssid, pass;
};

struct Seen {
  std::string ssid;
  int rssi = 0;
  bool locked = false;  // sifre ister
};

/** Telefon klavyeleri ' yerine kivrik isaret yazar; karsilastirmada ikisi ayni sayilir. */
inline std::string plainQuotes(std::string s) {
  for (const char* curly : {"\xE2\x80\x98", "\xE2\x80\x99"})
    for (size_t at; (at = s.find(curly)) != std::string::npos;) s.replace(at, 3, "'");
  return s;
}

/** Tarama sonucu: her ad bir kez (en guclusu), gucluden zayifa; adsiz (gizli) aglar atilir. */
inline std::vector<Seen> tidy(std::vector<Seen> seen) {
  std::stable_sort(seen.begin(), seen.end(), [](const Seen& a, const Seen& b) { return a.rssi > b.rssi; });
  std::vector<Seen> out;
  for (Seen& s : seen) {
    const bool twice = std::any_of(out.begin(), out.end(), [&](const Seen& o) { return o.ssid == s.ssid; });
    if (!s.ssid.empty() && !twice) out.push_back(std::move(s));
  }
  return out;
}

/** Elle yazilan ad: tam aynisi gorunmuyorsa ama yalniz kesme isareti farkli bir ag varsa onun adi. */
inline std::string matchTyped(const std::string& typed, const std::vector<Seen>& seen) {
  for (const Seen& s : seen)
    if (s.ssid == typed) return typed;
  for (const Seen& s : seen)
    if (plainQuotes(s.ssid) == plainQuotes(typed)) return s.ssid;
  return typed;
}

/** Hatirlanan aglar, en son kullanilan basta. */
class KnownList {
 public:
  static constexpr size_t MAX = 8;

  const std::vector<Known>& all() const { return items_; }

  const Known* find(const std::string& ssid) const {
    for (const Known& k : items_)
      if (k.ssid == ssid) return &k;
    return nullptr;
  }

  /** Agi basa alir; liste doluysa en eski dusurulur. Liste degistiyse true (flasa yazilmali). */
  bool remember(const std::string& ssid, const std::string& pass) {
    if (ssid.empty()) return false;
    if (!items_.empty() && items_[0].ssid == ssid && items_[0].pass == pass) return false;
    forget(ssid);
    items_.insert(items_.begin(), Known{ssid, pass});
    if (items_.size() > MAX) items_.resize(MAX);
    return true;
  }

  /** Listenin sonuna ekler (flastan okurken). */
  void append(const std::string& ssid, const std::string& pass) {
    if (!ssid.empty() && !find(ssid) && items_.size() < MAX) items_.push_back(Known{ssid, pass});
  }

  bool forget(const std::string& ssid) {
    const size_t before = items_.size();
    items_.erase(std::remove_if(items_.begin(), items_.end(), [&](const Known& k) { return k.ssid == ssid; }), items_.end());
    return items_.size() != before;
  }

  /** Denenecek ag: gorunen, bu turda denenmemis, en son kullanilan. Yoksa nullptr. */
  const Known* next(const std::vector<Seen>& seen, const std::vector<std::string>& tried) const {
    for (const Known& k : items_) {
      const bool here = std::any_of(seen.begin(), seen.end(), [&](const Seen& s) { return s.ssid == k.ssid; });
      if (here && std::find(tried.begin(), tried.end(), k.ssid) == tried.end()) return &k;
    }
    return nullptr;
  }

 private:
  std::vector<Known> items_;
};

/** JSON metni icinde ad: tirnak, ters bolu ve kontrol karakterleri. */
inline std::string jsonText(const std::string& s) {
  static const char* const HEX_DIGITS = "0123456789abcdef";
  std::string out;
  for (const char c : s) {
    const uint8_t b = uint8_t(c);
    if (c == '"' || c == '\\') out += '\\', out += c;
    else if (b < 0x20) out += "\\u00", out += HEX_DIGITS[b >> 4], out += HEX_DIGITS[b & 15];
    else out += c;
  }
  return out;
}

}  // namespace wifi
