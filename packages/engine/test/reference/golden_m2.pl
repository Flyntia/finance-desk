#!/usr/bin/perl
# Independent reference implementation (Math::BigFloat, 40 digits) for Finance Desk M2 golden tests.
use strict; use warnings; use Math::BigFloat;
Math::BigFloat->accuracy(40);
sub F { Math::BigFloat->new(shift) }
sub pw { my ($b,$e)=@_; return F($b)->copy->bpow(F($e)); }
sub r2 { my $x=F(shift); my $s=$x<0?-1:1; my $a=$x->copy->babs->bmul(100)->badd(F("0.5"))->bfloor->bdiv(100); return $s<0? -$a : $a; }

# 1) geometric means
sub gm { my @r=@_; my $p=F(1); $p->bmul(F(1)+F($_)/100) for @r; return (pw($p, F(1)/scalar(@r)) - 1)*100; }
my @h=(10,-10,5,20,-5);
print "S1 avg=", gm(@h)->bfround(-10), " w0=", gm(@h[0..2])->bfround(-10), " w1=", gm(@h[1..3])->bfround(-10), " w2=", gm(@h[2..4])->bfround(-10), "\n";

# generic PAC valuation: payments list [month, invested], returns per year, TER, stamp
sub pac { my ($pays,$months,$rets,$ter,$stamp)=@_;
  my %by; $by{$_->[0]} = ($by{$_->[0]}//F(0)) + F($_->[1]) for @$pays;
  my $v=F(0); my $mg=F(0); my $bo=F(0);
  my $cm = F(1) - pw(F(1)-F($ter)/100, F(1)/12);
  for my $m (0..$months-1){
    $v += $by{$m}//0;
    my $y=int($m/12); my $R=F($rets->[$y < @$rets ? $y : $#$rets])/100;
    my $rm = pw(F(1)+$R, F(1)/12) - 1;
    my $c = $v*$cm; $mg += $c; $v = $v + $v*$rm - $c;
    if ($m % 12 == 11) { my $b=$v*F($stamp)/100; $v-=$b; $bo+=$b; }
  }
  $v += $by{$months}//0;
  return ($v,$mg,$bo);
}
# 2) 100/month, 2y, linear 3%, TER 1.5, returns 6,-2, stamp .2, tax 26
{ my @p = map { [$_, F(100) - F(3)] } (0..23);
  my ($v,$mg,$bo)=pac(\@p,24,[6,-2],1.5,0.2); my $paid=F(2400); my $g=$v-$paid; my $tax=$g>0?$g*F("0.26"):F(0);
  print "P2 v=",r2($v)," mgmt=",r2($mg)," bollo=",r2($bo)," gain=",r2($g)," tax=",r2($tax)," net=",r2($v-$tax),"\n"; }
# 3) advance 12 instalments of 100, 5y monthly, 4% front_third_cap_third, TER 2, returns 5, stamp .2
{ my @raw=([0,1200]); push @raw,[$_,100] for (12..59);
  my $C=F(6000)*F("0.04"); my $c1 = F(80); my $rest = ($C-$c1)/(scalar(@raw)-1);
  my @p = map { [$raw[$_][0], F($raw[$_][1]) - ($_==0?$c1:$rest)] } 0..$#raw;
  my ($v,$mg,$bo)=pac(\@p,60,[5],2,0.2); my $g=$v-6000; my $tax=$g>0?$g*F("0.26"):F(0);
  print "P3 c1=",r2($c1)," rest=",r2($rest)," v=",r2($v)," mgmt=",r2($mg)," bollo=",r2($bo)," tax=",r2($tax),"\n"; }
# 4) pension 200/month 20y, returns 4, TER 1, no stamp, no commission; irpef 35
{ my @p = map { [$_, 200] } (0..239);
  my ($v)=pac(\@p,240,[4],1,0); my $paid=F(48000); my $g=$v-$paid; my $vafter = $g>0 ? $v - $g*F("0.2") : $v;
  my $tax=F(2400)*20*F("0.135"); my $sav=F(2400)*F("0.35")*20;
  print "P4 before=",r2($v)," final=",r2($vafter)," tax=",r2($tax)," net=",r2($vafter-$tax)," saving=",r2($sav),"\n"; }
# 5) planner lump 10000, 3y, g=0.6*7+0.4*3=5.4, a=1.5+0.2 => r=3.7%
{ my $v=F(10000)*pw(F("1.037"),3); my $g=$v-10000; print "L5 v=",r2($v)," tax=",r2($g*F("0.26"))," net=",r2($v-$g*F("0.26")),"\n";
  my $c=F(0); my $x=F(10000); for (1..3){ $c += $x*F("0.017"); $x*=F("1.037"); } print "L5 costs=",r2($c),"\n"; }
