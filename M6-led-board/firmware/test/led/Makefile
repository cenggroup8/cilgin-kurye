# PC tests for the LED part: output (M6-3, test_led) and motion, layers, demo (M6-4, test_m64). Run from this folder:
#   make test    build and run
#   make demo    M6-3 demo: fake input in, what the strips and the console give out
#   make clean
# The LED map header is made by tools/make_led_map/make-led-map.mjs; `make map` checks
# that it is up to date with the city plan and the strip layout (needs Node.js).
CXX ?= c++
CXXFLAGS ?= -std=c++17 -O2 -Wall -Wextra -Wpedantic

LED_SRC = ../../src/led/led_map.cpp ../../src/led/post_process.cpp ../../src/led/test_pattern.cpp \
          ../../src/led/output_stage.cpp ../../src/sys/settings.cpp ../../src/sys/board_console.cpp ../../src/quake/calibration.cpp
LED_HDR = $(wildcard ../../src/led/*.h) $(wildcard ../../src/sys/*.h)

M64_SRC = ../../src/led/led_map.cpp ../../src/led/road_graph.cpp ../../src/led/motion_smoother.cpp \
          ../../src/led/board_renderer.cpp ../../src/led/demo_mode.cpp

test: build/test_led build/test_led_uncut build/test_m64
	./build/test_led
	./build/test_led_uncut
	./build/test_m64

# M6-3 demo: fake input in, what the strips and the console give out.
demo: build/demo_m6_3
	./build/demo_m6_3

build/demo_m6_3: demo_m6_3.cpp $(LED_SRC) $(LED_HDR)
	@mkdir -p build
	$(CXX) $(CXXFLAGS) -o $@ demo_m6_3.cpp $(LED_SRC)

test-m64: build/test_m64
	./build/test_m64

build/test_m64: test_m64.cpp $(M64_SRC) $(LED_HDR) $(wildcard ../../src/link/*.h)
	@mkdir -p build
	$(CXX) $(CXXFLAGS) -o $@ test_m64.cpp $(M64_SRC)

build/test_led: test_led.cpp $(LED_SRC) $(LED_HDR)
	@mkdir -p build
	$(CXX) $(CXXFLAGS) -o $@ test_led.cpp $(LED_SRC)

# The same tests on the LED map of the uncut board (led_map_data_uncut.h).
build/test_led_uncut: test_led.cpp $(LED_SRC) $(LED_HDR)
	@mkdir -p build
	$(CXX) $(CXXFLAGS) -DM6_UNCUT_BOARD -o $@ test_led.cpp $(LED_SRC)

map:
	node ../../../../tools/make_led_map/make-led-map.mjs --check

clean:
	rm -rf build

.PHONY: test test-m64 map clean
