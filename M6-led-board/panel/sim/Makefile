# Virtual board: the panel's server mode on the PC (macOS, Linux). Run from this folder:
#   make          build build/virtual_board
#   make clean
# Usually you do not call make yourself: `node virtual_board.mjs` builds and starts it.
CXX ?= c++
CXXFLAGS ?= -std=c++17 -O2 -Wall -Wextra -Wno-unused-parameter -Wno-unused-private-field

SRC = virtual_board.cpp \
  ../src/team/link/msgpack.cpp ../src/team/link/protocol.cpp ../src/team/link/link.cpp \
  ../src/team/led/board_renderer.cpp ../src/team/led/led_map.cpp ../src/team/led/motion_smoother.cpp \
  ../src/team/led/post_process.cpp ../src/team/led/road_graph.cpp
HDR = net_socket.h $(wildcard ../src/team/link/*.h) $(wildcard ../src/team/led/*.h)

build/virtual_board: $(SRC) $(HDR)
	@mkdir -p build
	$(CXX) $(CXXFLAGS) -o $@ $(SRC)

clean:
	rm -rf build

.PHONY: clean
