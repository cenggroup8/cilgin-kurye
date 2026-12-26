# Tests of the panel code that does not need the board (macOS, Linux):  make test
CXX ?= c++
CXXFLAGS ?= -std=c++17 -O1 -g -Wall -Wextra -fsanitize=address,undefined

LED = ../src/team/led
LED_SRC = $(LED)/board_renderer.cpp $(LED)/led_map.cpp $(LED)/motion_smoother.cpp $(LED)/road_graph.cpp $(LED)/post_process.cpp

test: build/test_wifi_list build/test_motor_kick build/test_station
	./build/test_wifi_list
	./build/test_motor_kick
	./build/test_station

build/test_wifi_list: test_wifi_list.cpp ../src/wifi_list.h
	@mkdir -p build
	$(CXX) $(CXXFLAGS) -o $@ test_wifi_list.cpp

build/test_motor_kick: test_motor_kick.cpp ../src/motor_kick.h
	@mkdir -p build
	$(CXX) $(CXXFLAGS) -o $@ test_motor_kick.cpp

build/test_station: test_station.cpp $(LED_SRC) $(wildcard $(LED)/*.h)
	@mkdir -p build
	$(CXX) $(CXXFLAGS) -o $@ test_station.cpp $(LED_SRC)

clean:
	rm -rf build

.PHONY: test clean
