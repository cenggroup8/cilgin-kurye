# Tests of the panel code that does not need the board (macOS, Linux):  make test
CXX ?= c++
CXXFLAGS ?= -std=c++17 -O1 -g -Wall -Wextra -fsanitize=address,undefined

test: build/test_wifi_list
	./build/test_wifi_list

build/test_wifi_list: test_wifi_list.cpp ../src/wifi_list.h
	@mkdir -p build
	$(CXX) $(CXXFLAGS) -o $@ test_wifi_list.cpp

clean:
	rm -rf build

.PHONY: test clean
