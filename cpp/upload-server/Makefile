MAKEFLAGS:=-rR -j

LD=g++
CXX=g++

CPPFLAGS :=
LDFLAGS :=
CFLAGS :=

allsrc:=$(wildcard *.cc *.c)

exeexe:= upload-server log-server

all: $(exeexe)

.PHONY: install

insexe:= $(patsubst %, /var/cell411/cell411-%/upload-server, empty parse)

$(insexe): %/upload-server: upload-server
	@sleep 1
	sudo mv $@ $@.old
	sudo cp $< $@

install: $(insexe)

exesrc:= $(patsubst %,%.cc,$(exeexe))
execpp:= $(patsubst %.cc,obj/%.ii,$(exesrc))
exeobj:= $(patsubst %.ii,%.oo,$(execpp))

libsrc:= $(filter-out $(exesrc), $(allsrc))
libcpp:= $(patsubst %.cc,obj/%.ii,$(libsrc))
libobj:= $(patsubst %.ii,%.oo,$(libcpp))
liball:= $(libsrc) $(libobj) $(libcpp)
all: $(exeexe)

allexe:= $(exesrc) $(exeobj) $(execpp)
allobj:= $(libobj) $(exeobj)
allcpp:= $(libcpp) $(execpp)

#$(warning libsrc:=$(libsrc))

libsimp.a: $(libobj)
	ar -r $@ $?

.PRECIOUS: $(liball) $(allexe)

$(exeexe): %: obj/%.oo libsimp.a ldflags
	g++ -o $@ $< $(shell cat ldflags)


$(allobj): obj/%.oo: obj/%.ii cxxflags
	@mkdir -p obj
	g++ -o $@ $< -c $(shell cat cxxflags)

$(allcpp): obj/%.ii: %.cc $(wildcard *.hh) cppflags cxxflags
	@mkdir -p obj
	g++ -o $@ $< -E $(shell cat cppflags) -MF$(patsubst %.ii,%.dd,$@)


clean:
	rm -f *.a $(exeexe)
	rm -fr log obj

include /dev/null $(wildcard obj/*.dd)
